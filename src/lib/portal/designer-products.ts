import { uploadedPhotoKey, type Product, type ProductColor } from "@/lib/designer-catalog";
import { deleteBlobs } from "./blob";
import { listAllDesignerProducts } from "./designer-catalog-db";
import { addDesignerProductColor, getDesignerProductColors } from "./designer-product-colors";
import { normalizeName, parsePhotoName, photoFileName, productsForStyle, sideNamed } from "./designer-photo-names";
import { db } from "./db";
import { createFolder, getFolderProductId, toFile } from "./files";
import { PortalError } from "./http";
import { swatchFromPhoto } from "./swatch";
import type { FolderFile } from "./types";

const DESIGNER_PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Whether a content type is one the designer tool can actually show as a product photo -- gates auto-linking a Files-app upload so a same-named non-image file can't "match" and end up as a broken image in the designer. */
export function isDesignerPhotoType(contentType: string): boolean {
  return DESIGNER_PHOTO_TYPES.has(contentType);
}

/** The picker's thumbnail key for every product -- its first side, first color -- so the picker's one-row-per-product fetch (getDesignerThumbnailImages) knows exactly which keys to ask for. */
export function thumbnailKeysFor(products: Product[], colorOverrides: Record<string, ProductColor[]>): string[] {
  return products.map((p) => {
    const colors = colorOverrides[p.id] ?? p.colors;
    return uploadedPhotoKey(p.id, p.sides[0], colors[0]?.id ?? "white");
  });
}

async function findSide(productId: string, sideId: string) {
  const product = (await listAllDesignerProducts()).find((p) => p.id === productId);
  if (!product) throw new PortalError("Unknown product.");
  const side = product.sides.find((s) => s.id === sideId);
  if (!side) throw new PortalError("Unknown side.");
  return { product, side };
}

/** The product's style number as it should appear in the Product Designer cabinet's folder/file names -- its item number as staff typed it, or the product's own id when none is set. Deliberately not customerSku(), which adds a "GM" prefix meant for customers, not staff. */
function styleFor(product: Pick<Product, "id" | "itemNumber">): string {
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

export type MatchedProductPhoto = { sideId: string; colorName: string };

/** The side and color a file name gives for this product (see designer-photo-names.ts), or null if it doesn't follow the convention. The color may be one the product doesn't list yet. */
function matchPhotoName(product: Product, fileName: string): MatchedProductPhoto | null {
  const name = parsePhotoName(fileName);
  if (!name || !productsForStyle([product], name.style).length) return null;
  const side = sideNamed(product, name.side);
  return side ? { sideId: side.id, colorName: name.color } : null;
}

/**
 * Which product a file uploaded into a folder is a photo for, if its name
 * follows the convention: the folder's own product, or for any other folder
 * inside the Product Designer cabinet, the one product its style names.
 */
export async function matchFolderPhoto(
  folderId: number,
  fileName: string,
): Promise<(MatchedProductPhoto & { productId: string }) | null> {
  const name = parsePhotoName(fileName);
  if (!name) return null;
  const products = await listAllDesignerProducts();
  const own = await getFolderProductId(folderId);
  const found = own ? products.filter((p) => p.id === own) : productsForStyle(products, name.style);
  const product = found.length === 1 ? found[0] : undefined;
  const match = product ? matchPhotoName(product, fileName) : null;
  return product && match ? { productId: product.id, ...match } : null;
}

/** The product's color of this name, adding it (with a swatch read from the photo) if the product doesn't have it yet. */
export async function findOrAddPhotoColor(
  productId: string,
  colorName: string,
  loadImage: () => Promise<Buffer>,
): Promise<{ id: string; name: string; added: boolean }> {
  const product = (await listAllDesignerProducts()).find((p) => p.id === productId);
  if (!product) throw new PortalError("Unknown product.");
  const colors = (await getDesignerProductColors())[productId] ?? product.colors;
  const wanted = normalizeName(colorName);
  const existing = colors.find((c) => normalizeName(c.name) === wanted || normalizeName(c.id) === wanted);
  if (existing) return { id: existing.id, name: existing.name, added: false };
  const hex = await swatchFromPhoto(await loadImage());
  const added = await addDesignerProductColor(productId, colorName, hex);
  return { id: added.id, name: added.name, added: true };
}

/** The product's folder under the "Product Designer" file cabinet, creating it (and the cabinet itself, if somehow missing) the first time a photo is uploaded for a product that doesn't have one yet -- the normal case is already created by the one-time migration in file-cabinets.ts. */
async function findOrCreateProductFolder(productId: string): Promise<number> {
  const sql = await db();
  const [existing] = await sql`select id from file_folders where product_id = ${productId}`;
  if (existing) return Number(existing.id);

  const [cabinet] = await sql`select id from file_folders where parent_folder_id is null and name = 'Product Designer'`;
  const cabinetId = cabinet ? Number(cabinet.id) : await createFolder("Product Designer", "system", null);

  const product = (await listAllDesignerProducts()).find((p) => p.id === productId);
  const style = product ? styleFor(product) : productId;

  // A folder someone made by hand for this style ("5000", "G5000 - Tee") becomes the product's folder.
  if (product) {
    const unlinked = await sql`select id, name from file_folders where parent_folder_id = ${cabinetId} and product_id = ''`;
    const own = unlinked.find((f) => productsForStyle([product], String(f.name).split(" - ")[0] ?? "").length > 0);
    if (own) {
      await sql`update file_folders set product_id = ${productId} where id = ${own.id}`;
      return Number(own.id);
    }
  }

  const label = `${style} - ${product?.name ?? productId}`;
  const folderId = await createFolder(label, "system", cabinetId);
  try {
    await sql`update file_folders set product_id = ${productId} where id = ${folderId}`;
  } catch (err) {
    // Lost a race with a concurrent upload that just created this same product's folder -- use its row instead.
    const [winner] = await sql`select id from file_folders where product_id = ${productId}`;
    if (!winner) throw err;
    return Number(winner.id);
  }
  return folderId;
}

type ImageRow = { product_id: string; side_id: string; color_id: string; url: string };

function toRecord(rows: ImageRow[]): Record<string, string> {
  return Object.fromEntries(rows.map((r) => [`${r.product_id}:${r.side_id}:${r.color_id}`, r.url]));
}

/** All staff-uploaded photos, keyed by uploadedPhotoKey (product-scoped) -- outranks Stage's naming-convention guess. Lives in the "Product Designer" file cabinet (one folder per product, one file per side/color) -- see /portal/files. */
export async function getDesignerProductImages(): Promise<Record<string, string>> {
  const sql = await db();
  const rows = (await sql`
    select f.product_id, ff.side_id, ff.color_id, ff.url
    from folder_files ff join file_folders f on f.id = ff.folder_id
    where f.product_id <> '' and ff.side_id <> ''`) as unknown as ImageRow[];
  return toRecord(rows);
}

/** Same as getDesignerProductImages, but only the given products' uploads -- for a page that only ever needs one or a handful, not the whole catalog. */
export async function getDesignerProductImagesFor(productIds: string[]): Promise<Record<string, string>> {
  if (!productIds.length) return {};
  const sql = await db();
  const rows = (await sql`
    select f.product_id, ff.side_id, ff.color_id, ff.url
    from folder_files ff join file_folders f on f.id = ff.folder_id
    where f.product_id = any(${productIds}) and ff.side_id <> ''`) as unknown as ImageRow[];
  return toRecord(rows);
}

/** Just the given exact keys -- for the product picker's thumbnails, which only ever show one (side, color) per product, never the full per-product cross-product getDesignerProductImagesFor returns. */
export async function getDesignerThumbnailImages(keys: string[]): Promise<Record<string, string>> {
  if (!keys.length) return {};
  const triples = keys.map((k) => k.split(":"));
  const productIds = triples.map((t) => t[0] ?? "");
  const sideIds = triples.map((t) => t[1] ?? "");
  const colorIds = triples.map((t) => t[2] ?? "");
  const sql = await db();
  const rows = (await sql`
    select f.product_id, ff.side_id, ff.color_id, ff.url
    from folder_files ff join file_folders f on f.id = ff.folder_id
    where (f.product_id, ff.side_id, ff.color_id) in (
      select * from unnest(${productIds}::text[], ${sideIds}::text[], ${colorIds}::text[])
    )`) as unknown as ImageRow[];
  return toRecord(rows);
}

export async function setDesignerProductImage(
  productId: string,
  sideId: string,
  colorId: string,
  url: string,
  size = 0,
  uploadedBy = "staff",
): Promise<{ key: string; file: FolderFile }> {
  const { product, side } = await findSide(productId, sideId);
  const colors = (await getDesignerProductColors())[productId] ?? product.colors;
  const color = colors.find((c) => c.id === colorId);
  if (!color) throw new PortalError("Unknown color.");

  const folderId = await findOrCreateProductFolder(productId);
  const ext = extensionFromUrl(url);
  const fileName = photoFileName(product, side, color.name, ext);

  const sql = await db();
  const [existing] = await sql`
    select url from folder_files where folder_id = ${folderId} and side_id = ${side.id} and color_id = ${colorId}`;
  const [row] = await sql`
    insert into folder_files (folder_id, file_name, url, content_type, size, side_id, color_id, uploaded_by)
    values (${folderId}, ${fileName}, ${url}, ${contentTypeForExt(ext)}, ${size}, ${side.id}, ${colorId}, ${uploadedBy})
    on conflict (folder_id, side_id, color_id) where side_id <> ''
    do update set file_name = excluded.file_name, url = excluded.url, content_type = excluded.content_type,
      size = excluded.size, uploaded_by = excluded.uploaded_by, created_at = now()
    returning *`;
  if (existing && existing.url !== url) await deleteBlobs([existing.url as string]);
  return { key: uploadedPhotoKey(productId, side, colorId), file: toFile(row) };
}

export type OrganizeResult = { moved: number; skipped: number; addedColors: string[] };

/**
 * Sweeps every image sitting loose at the "Product Designer" cabinet's own
 * top level (not yet inside a product's folder) and, where its name follows
 * the photo naming convention for exactly one product, moves it into that
 * product's folder -- the same linking a normal upload gets. A non-image
 * file is left alone entirely (not even counted); an image whose name
 * doesn't match any product is left in place and counted as skipped, so
 * staff can rename and re-run.
 */
export async function organizeProductDesignerCabinet(uploadedBy: string): Promise<OrganizeResult> {
  const sql = await db();
  const [cabinet] = await sql`select id from file_folders where parent_folder_id is null and name = 'Product Designer'`;
  if (!cabinet) return { moved: 0, skipped: 0, addedColors: [] };
  const cabinetId = Number(cabinet.id);

  const loose = await sql`
    select id, file_name, url, content_type, size from folder_files
    where folder_id = ${cabinetId} and side_id = ''`;

  const products = await listAllDesignerProducts();
  let moved = 0;
  let skipped = 0;
  const addedColors: string[] = [];

  for (const row of loose) {
    if (!isDesignerPhotoType(String(row.content_type ?? ""))) continue;

    const name = parsePhotoName(String(row.file_name));
    const found = name ? productsForStyle(products, name.style) : [];
    const product = found.length === 1 ? found[0] : undefined;
    const match = product ? matchPhotoName(product, String(row.file_name)) : null;
    if (!product || !match) {
      skipped++;
      continue;
    }

    const url = String(row.url);
    const color = await findOrAddPhotoColor(product.id, match.colorName, async () => {
      const response = await fetch(url);
      return Buffer.from(await response.arrayBuffer());
    });
    if (color.added) addedColors.push(color.name);
    await setDesignerProductImage(product.id, match.sideId, color.id, url, Number(row.size) || 0, uploadedBy);
    // The blob now lives on the product-folder row setDesignerProductImage
    // just wrote -- only drop the loose pointer to it here, not the blob.
    await sql`delete from folder_files where id = ${row.id}`;
    moved++;
  }

  return { moved, skipped, addedColors };
}

export async function deleteDesignerProductImage(productId: string, sideId: string, colorId: string) {
  const { product, side } = await findSide(productId, sideId);
  const colors = (await getDesignerProductColors())[productId] ?? product.colors;
  if (!colors.some((c) => c.id === colorId)) throw new PortalError("Unknown color.");
  const sql = await db();
  const [existing] = await sql`
    delete from folder_files ff using file_folders f
    where f.id = ff.folder_id and f.product_id = ${productId} and ff.side_id = ${side.id} and ff.color_id = ${colorId}
    returning ff.url`;
  if (existing) await deleteBlobs([existing.url as string]);
}
