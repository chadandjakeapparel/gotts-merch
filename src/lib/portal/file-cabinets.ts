import type { db } from "./db";
import { PORTAL_DOCS_FOLDER, PORTAL_DOCS_RECORD_FOLDERS, uniqueSlug } from "./files";

type Sql = Awaited<ReturnType<typeof db>>;

/**
 * Ensures the two root-level cabinets exist, and that every other
 * pre-existing root folder lives under "Internal" -- run once at boot (see
 * db.ts); a no-op on every later boot once there's nothing left at the true
 * root but the two cabinets themselves.
 */
export async function ensureFileCabinets(sql: Sql): Promise<{ internalId: number; productDesignerId: number }> {
  async function ensureRootFolder(name: string): Promise<number> {
    const [existing] = await sql`select id from file_folders where parent_folder_id is null and name = ${name}`;
    if (existing) return Number(existing.id);
    const slug = await uniqueSlug(sql, name);
    // Concurrent cold starts can both reach this point before either has
    // inserted -- on_conflict makes the loser a no-op instead of a thrown
    // error; it then just looks up the winner's row.
    const [row] = await sql`
      insert into file_folders (name, parent_folder_id, share_token) values (${name}, null, ${slug})
      on conflict (share_token) do nothing
      returning id`;
    if (row) return Number(row.id);
    const [winner] = await sql`select id from file_folders where parent_folder_id is null and name = ${name}`;
    if (winner) return Number(winner.id);
    throw new Error(`Could not create or find the "${name}" folder.`);
  }

  const internalId = await ensureRootFolder("Internal");
  const productDesignerId = await ensureRootFolder("Product Designer");

  // An older deployment doesn't know this folder and would file it under "Internal" -- bring it back first.
  await sql`update file_folders set parent_folder_id = null where parent_folder_id = ${internalId} and name = ${PORTAL_DOCS_FOLDER}`;
  const portalDocsId = await ensureRootFolder(PORTAL_DOCS_FOLDER);

  await sql`
    update file_folders set parent_folder_id = ${portalDocsId}, updated_at = now()
    where (parent_folder_id = ${internalId} or parent_folder_id is null) and name in ${sql(PORTAL_DOCS_RECORD_FOLDERS)}`;

  await sql`
    update file_folders set parent_folder_id = ${internalId}, updated_at = now()
    where parent_folder_id is null and id not in (${internalId}, ${productDesignerId}, ${portalDocsId})`;

  return { internalId, productDesignerId };
}

// This runs inside db()'s own bootstrap chain (see db.ts), before db() has
// resolved -- calling back into db(), directly or through any helper that
// does (listAllDesignerProducts included), would await a promise from
// inside one of its own .then() callbacks and deadlock forever. Everything
// below talks to the already-connected `sql` client only. The built-in
// products' base names are hardcoded here (mirroring PRODUCTS in
// designer-catalog.ts) for exactly that reason.
const BUILT_IN_PRODUCT_NAMES: Record<string, string> = {
  tee: "Classic T-Shirt",
  longsleeve: "Long Sleeve Tee",
  crew: "Crewneck Sweatshirt",
  hoodie: "Pullover Hoodie",
};

function extensionFromUrl(url: string): string {
  return (url.match(/\.([a-zA-Z0-9]+)(?:\?.*)?$/)?.[1] || "jpg").toLowerCase();
}

function contentTypeForExt(ext: string): string {
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  return "application/octet-stream";
}

/** The product's style number and the folder label it should get -- its item number as staff typed it (or the product's own id when none is set) and its name, both with any staff override applied. */
async function resolveProductFolderLabel(sql: Sql, productId: string): Promise<{ style: string; label: string }> {
  const [override] = await sql`
    select name, item_number from designer_product_overrides where product_id = ${productId}`;
  const [created] = await sql`select name from designer_products where id = ${productId}`;
  const baseName = (created?.name as string | undefined) ?? BUILT_IN_PRODUCT_NAMES[productId] ?? productId;
  const name = (override?.name as string) || baseName;
  const style = (override?.item_number as string) || productId;
  return { style, label: `${style} - ${name}` };
}

/**
 * One-time move of every photo staff have uploaded for a designer product
 * (previously tracked in the now-retired designer_product_images table)
 * into a real per-product folder under the "Product Designer" cabinet --
 * a no-op once that table is gone. Run once at boot, after ensureFileCabinets.
 */
export async function migrateDesignerProductImages(sql: Sql, productDesignerId: number): Promise<void> {
  const [tableRow] = await sql`select to_regclass('public.designer_product_images') as reg`;
  if (!tableRow?.reg) return;

  const rows = await sql`select key, url from designer_product_images`;
  if (rows.length) {
    const folderIdByProduct = new Map<string, number>();
    const styleByProduct = new Map<string, string>();

    for (const row of rows) {
      const [productId, sideId, colorId] = String(row.key).split(":");
      // Pre-migration key formats (path-derived, no colons) have nothing to
      // migrate -- they're long-orphaned and about to be dropped with the
      // table anyway.
      if (!productId || !sideId || !colorId) continue;

      let folderId = folderIdByProduct.get(productId);
      let style = styleByProduct.get(productId);
      if (folderId == null || style === undefined) {
        const [existing] = await sql`select id from file_folders where product_id = ${productId}`;
        const resolved = await resolveProductFolderLabel(sql, productId);
        style = resolved.style;
        if (existing) {
          folderId = Number(existing.id);
        } else {
          const slug = await uniqueSlug(sql, resolved.label);
          // Same concurrent-cold-start race as ensureRootFolder above.
          const [created] = await sql`
            insert into file_folders (name, parent_folder_id, share_token, product_id)
            values (${resolved.label}, ${productDesignerId}, ${slug}, ${productId})
            on conflict (product_id) where product_id <> '' do nothing
            returning id`;
          if (created) {
            folderId = Number(created.id);
          } else {
            const [winner] = await sql`select id from file_folders where product_id = ${productId}`;
            if (!winner) throw new Error(`Could not create or find the folder for product "${productId}".`);
            folderId = Number(winner.id);
          }
        }
        folderIdByProduct.set(productId, folderId);
        styleByProduct.set(productId, style);
      }

      const ext = extensionFromUrl(String(row.url));
      const fileName = `${style}-${sideId}-${colorId}.${ext}`;

      await sql`
        insert into folder_files (folder_id, file_name, url, content_type, side_id, color_id, uploaded_by)
        values (${folderId}, ${fileName}, ${row.url}, ${contentTypeForExt(ext)}, ${sideId}, ${colorId}, 'migration')
        on conflict (folder_id, side_id, color_id) where side_id <> '' do nothing`;
    }
  }

  // "if exists" because a concurrent cold start's run of this same function
  // may have already dropped it by the time this one gets here.
  await sql`drop table if exists designer_product_images`;
}
