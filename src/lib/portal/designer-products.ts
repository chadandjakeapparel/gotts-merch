import { uploadedPhotoKey, type Product, type ProductColor } from "@/lib/designer-catalog";
import { deleteBlobs } from "./blob";
import { listAllDesignerProducts } from "./designer-catalog-db";
import { getDesignerProductColors } from "./designer-product-colors";
import { db } from "./db";
import { PortalError } from "./http";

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

/** All staff-uploaded photos, keyed by uploadedPhotoKey (product-scoped) -- outranks Stage's naming-convention guess. */
export async function getDesignerProductImages(): Promise<Record<string, string>> {
  const sql = await db();
  const rows = await sql`select key, url from designer_product_images`;
  return Object.fromEntries(rows.map((r) => [r.key as string, r.url as string]));
}

/** Same as getDesignerProductImages, but only the given products' uploads -- for a page that only ever needs one or a handful, not the whole catalog. */
export async function getDesignerProductImagesFor(productIds: string[]): Promise<Record<string, string>> {
  if (!productIds.length) return {};
  const sql = await db();
  const rows = await sql`
    select key, url from designer_product_images where split_part(key, ':', 1) = any(${productIds})`;
  return Object.fromEntries(rows.map((r) => [r.key as string, r.url as string]));
}

/** Just the given exact keys -- for the product picker's thumbnails, which only ever show one (side, color) per product, never the full per-product cross-product getDesignerProductImagesFor returns. */
export async function getDesignerThumbnailImages(keys: string[]): Promise<Record<string, string>> {
  if (!keys.length) return {};
  const sql = await db();
  const rows = await sql`select key, url from designer_product_images where key = any(${keys})`;
  return Object.fromEntries(rows.map((r) => [r.key as string, r.url as string]));
}

export async function setDesignerProductImage(productId: string, sideId: string, colorId: string, url: string) {
  const { product, side } = await findSide(productId, sideId);
  const colors = (await getDesignerProductColors())[productId] ?? product.colors;
  if (!colors.some((c) => c.id === colorId)) throw new PortalError("Unknown color.");
  const key = uploadedPhotoKey(productId, side, colorId);
  const sql = await db();
  const [existing] = await sql`select url from designer_product_images where key = ${key}`;
  await sql`
    insert into designer_product_images (key, url) values (${key}, ${url})
    on conflict (key) do update set url = excluded.url, updated_at = now()`;
  if (existing && existing.url !== url) await deleteBlobs([existing.url]);
  return key;
}

export async function deleteDesignerProductImage(productId: string, sideId: string, colorId: string) {
  const { product, side } = await findSide(productId, sideId);
  const colors = (await getDesignerProductColors())[productId] ?? product.colors;
  if (!colors.some((c) => c.id === colorId)) throw new PortalError("Unknown color.");
  const key = uploadedPhotoKey(productId, side, colorId);
  const sql = await db();
  const [existing] = await sql`delete from designer_product_images where key = ${key} returning url`;
  if (existing) await deleteBlobs([existing.url]);
}
