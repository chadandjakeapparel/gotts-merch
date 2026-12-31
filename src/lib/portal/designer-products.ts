import { uploadedPhotoKey } from "@/lib/designer-catalog";
import { deleteBlobs } from "./blob";
import { listAllDesignerProducts } from "./designer-catalog-db";
import { getDesignerProductColors } from "./designer-product-colors";
import { db } from "./db";
import { PortalError } from "./http";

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
