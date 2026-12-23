import { PRODUCTS, sidePhotoUrl } from "@/lib/designer-catalog";
import { deleteBlobs } from "./blob";
import { db } from "./db";
import { PortalError } from "./http";

/** The only sides a real photo makes sense for -- Left/Right Sleeve reuse Front's. */
const PHOTO_SIDES = ["front", "back"] as const;
export type PhotoSideId = (typeof PHOTO_SIDES)[number];

function findSide(productId: string, sideId: string) {
  if (!PHOTO_SIDES.includes(sideId as PhotoSideId)) throw new PortalError("That side doesn't take its own photo.");
  const product = PRODUCTS.find((p) => p.id === productId);
  if (!product) throw new PortalError("Unknown product.");
  const side = product.sides.find((s) => s.id === sideId);
  if (!side) throw new PortalError("Unknown side.");
  return { product, side };
}

/** All staff-uploaded photos, keyed the same way the designer guesses a filename (see sidePhotoUrl) -- so an upload simply outranks the guess. */
export async function getDesignerProductImages(): Promise<Record<string, string>> {
  const sql = await db();
  const rows = await sql`select key, url from designer_product_images`;
  return Object.fromEntries(rows.map((r) => [r.key as string, r.url as string]));
}

export async function setDesignerProductImage(productId: string, sideId: string, colorId: string, url: string) {
  const { product, side } = findSide(productId, sideId);
  if (!product.colors.some((c) => c.id === colorId)) throw new PortalError("Unknown color.");
  const key = sidePhotoUrl(side, colorId);
  const sql = await db();
  const [existing] = await sql`select url from designer_product_images where key = ${key}`;
  await sql`
    insert into designer_product_images (key, url) values (${key}, ${url})
    on conflict (key) do update set url = excluded.url, updated_at = now()`;
  if (existing && existing.url !== url) await deleteBlobs([existing.url]);
  return key;
}

export async function deleteDesignerProductImage(productId: string, sideId: string, colorId: string) {
  const { product, side } = findSide(productId, sideId);
  if (!product.colors.some((c) => c.id === colorId)) throw new PortalError("Unknown color.");
  const key = sidePhotoUrl(side, colorId);
  const sql = await db();
  const [existing] = await sql`delete from designer_product_images where key = ${key} returning url`;
  if (existing) await deleteBlobs([existing.url]);
}
