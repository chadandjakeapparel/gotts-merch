import type { ProductColor } from "@/lib/designer-catalog";
import { listAllDesignerProducts } from "./designer-catalog-db";
import { db } from "./db";
import { PortalError } from "./http";

async function findProduct(productId: string) {
  const product = (await listAllDesignerProducts()).find((p) => p.id === productId);
  if (!product) throw new PortalError("Unknown product.");
  return product;
}

function normalizeHex(hex: string) {
  const trimmed = hex.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(trimmed)) throw new PortalError("Hex must look like #RRGGBB.");
  return trimmed.toLowerCase();
}

function slugify(name: string) {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

type ColorOverrideRow = { id: string; name: string; hex: string; sortOrder: number };

function mergeColorOverrides(
  rows: readonly Record<string, unknown>[],
  products: readonly { id: string; colors: ProductColor[] }[],
): Record<string, ProductColor[]> {
  const byProduct = new Map<string, ColorOverrideRow[]>();
  for (const r of rows) {
    const productId = r.product_id as string;
    const list = byProduct.get(productId) ?? [];
    list.push({
      id: r.color_id as string,
      name: r.name as string,
      hex: r.hex as string,
      sortOrder: Number(r.sort_order),
    });
    byProduct.set(productId, list);
  }

  const result: Record<string, ProductColor[]> = {};
  for (const product of products) {
    const overrides = byProduct.get(product.id);
    if (!overrides) continue;
    const overrideMap = new Map(overrides.map((o) => [o.id, o]));
    const merged: ProductColor[] = product.colors.map((c) => {
      const o = overrideMap.get(c.id);
      if (!o) return c;
      overrideMap.delete(c.id);
      return { id: c.id, name: o.name, hex: o.hex };
    });
    const added = [...overrideMap.values()]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((o) => ({ id: o.id, name: o.name, hex: o.hex }));
    result[product.id] = [...merged, ...added];
  }
  return result;
}

/** Every product's effective color list, catalog defaults merged with any staff overrides/additions. */
export async function getDesignerProductColors(): Promise<Record<string, ProductColor[]>> {
  const sql = await db();
  const rows = await sql`
    select product_id, color_id, name, hex, sort_order
    from designer_product_colors
    order by product_id, sort_order, name`;
  return mergeColorOverrides(rows, await listAllDesignerProducts());
}

/** Same as getDesignerProductColors, but only for the given products -- for a page that only ever needs one or a handful, not the whole catalog. */
export async function getDesignerProductColorsFor(productIds: string[]): Promise<Record<string, ProductColor[]>> {
  if (!productIds.length) return {};
  const sql = await db();
  const rows = await sql`
    select product_id, color_id, name, hex, sort_order
    from designer_product_colors
    where product_id = any(${productIds})
    order by product_id, sort_order, name`;
  const products = (await listAllDesignerProducts()).filter((p) => productIds.includes(p.id));
  return mergeColorOverrides(rows, products);
}

/** Adds a brand-new color to a product's list, picking a unique id from its name. */
export async function addDesignerProductColor(productId: string, name: string, hex: string) {
  const product = await findProduct(productId);
  const trimmedName = name.trim();
  if (!trimmedName) throw new PortalError("Color name is required.");
  const normalizedHex = normalizeHex(hex);

  const sql = await db();
  const existingRows = await sql`select color_id from designer_product_colors where product_id = ${productId}`;
  const existingIds = new Set([
    ...product.colors.map((c) => c.id),
    ...existingRows.map((r) => r.color_id as string),
  ]);
  const base = slugify(trimmedName) || "color";
  let colorId = base;
  let n = 2;
  while (existingIds.has(colorId)) colorId = `${base}-${n++}`;

  const [{ next_sort }] = await sql`
    select coalesce(max(sort_order), 0) + 1 as next_sort
    from designer_product_colors where product_id = ${productId}`;
  await sql`
    insert into designer_product_colors (product_id, color_id, name, hex, sort_order)
    values (${productId}, ${colorId}, ${trimmedName}, ${normalizedHex}, ${next_sort})`;
  return { id: colorId, name: trimmedName, hex: normalizedHex };
}

/** Renames/recolors a color (catalog-default or staff-added) for one product. */
export async function renameDesignerProductColor(
  productId: string,
  colorId: string,
  name: string,
  hex: string,
) {
  const product = await findProduct(productId);
  const trimmedName = name.trim();
  if (!trimmedName) throw new PortalError("Color name is required.");
  const normalizedHex = normalizeHex(hex);

  const sql = await db();
  const catalogColor = product.colors.find((c) => c.id === colorId);
  const [existingOverride] = await sql`
    select 1 from designer_product_colors where product_id = ${productId} and color_id = ${colorId}`;
  if (!catalogColor && !existingOverride) throw new PortalError("Unknown color.");

  const [{ next_sort }] = await sql`
    select coalesce(max(sort_order), 0) + 1 as next_sort
    from designer_product_colors where product_id = ${productId}`;
  await sql`
    insert into designer_product_colors (product_id, color_id, name, hex, sort_order)
    values (${productId}, ${colorId}, ${trimmedName}, ${normalizedHex}, ${next_sort})
    on conflict (product_id, color_id) do update set
      name = excluded.name, hex = excluded.hex, updated_at = now()`;
  return { id: colorId, name: trimmedName, hex: normalizedHex };
}

/** Clears a product's override for a color, reverting it to the catalog default (or removing it, if staff-added). */
export async function removeDesignerProductColorOverride(productId: string, colorId: string) {
  await findProduct(productId);
  const sql = await db();
  await sql`delete from designer_product_colors where product_id = ${productId} and color_id = ${colorId}`;
}
