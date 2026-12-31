import { listAllDesignerProducts } from "./designer-catalog-db";
import type { db } from "./db";
import { uniqueSlug } from "./files";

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
    const [row] = await sql`
      insert into file_folders (name, parent_folder_id, share_token) values (${name}, null, ${slug}) returning id`;
    return Number(row.id);
  }

  const internalId = await ensureRootFolder("Internal");
  const productDesignerId = await ensureRootFolder("Product Designer");

  await sql`
    update file_folders set parent_folder_id = ${internalId}, updated_at = now()
    where parent_folder_id is null and id not in (${internalId}, ${productDesignerId})`;

  return { internalId, productDesignerId };
}

/** The product's style number as it should appear in a file/folder name -- its item number as staff typed it, or the product's own id when none is set. */
function styleFor(product: { id: string; itemNumber?: string }): string {
  return product.itemNumber || product.id;
}

function extensionFromUrl(url: string): string {
  return (url.match(/\.([a-zA-Z0-9]+)(?:\?.*)?$/)?.[1] || "jpg").toLowerCase();
}

function contentTypeForExt(ext: string): string {
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  return "application/octet-stream";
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
    const products = await listAllDesignerProducts();
    const byId = new Map(products.map((p) => [p.id, p]));
    const folderIdByProduct = new Map<string, number>();

    for (const row of rows) {
      const [productId, sideId, colorId] = String(row.key).split(":");
      // Pre-migration key formats (path-derived, no colons) have nothing to
      // migrate -- they're long-orphaned and about to be dropped with the
      // table anyway.
      if (!productId || !sideId || !colorId) continue;

      let folderId = folderIdByProduct.get(productId);
      if (folderId == null) {
        const [existing] = await sql`select id from file_folders where product_id = ${productId}`;
        if (existing) {
          folderId = Number(existing.id);
        } else {
          const product = byId.get(productId);
          const style = product ? styleFor(product) : productId;
          const label = `${style} - ${product?.name ?? productId}`;
          const slug = await uniqueSlug(sql, label);
          const [created] = await sql`
            insert into file_folders (name, parent_folder_id, share_token, product_id)
            values (${label}, ${productDesignerId}, ${slug}, ${productId}) returning id`;
          folderId = Number(created.id);
        }
        folderIdByProduct.set(productId, folderId);
      }

      const product = byId.get(productId);
      const style = product ? styleFor(product) : productId;
      const ext = extensionFromUrl(String(row.url));
      const fileName = `${style}-${sideId}-${colorId}.${ext}`;

      await sql`
        insert into folder_files (folder_id, file_name, url, content_type, side_id, color_id, uploaded_by)
        values (${folderId}, ${fileName}, ${row.url}, ${contentTypeForExt(ext)}, ${sideId}, ${colorId}, 'migration')
        on conflict (folder_id, side_id, color_id) where side_id <> '' do nothing`;
    }
  }

  await sql`drop table designer_product_images`;
}
