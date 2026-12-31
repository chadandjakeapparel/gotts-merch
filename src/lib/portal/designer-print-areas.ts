import type { PrintArea } from "@/lib/designer-catalog";
import { listAllDesignerProducts } from "./designer-catalog-db";
import { db } from "./db";
import { PortalError } from "./http";

async function findSide(productId: string, sideId: string) {
  const product = (await listAllDesignerProducts()).find((p) => p.id === productId);
  if (!product) throw new PortalError("Unknown product.");
  const side = product.sides.find((s) => s.id === sideId);
  if (!side) throw new PortalError("Unknown side.");
  return { product, side };
}

function keyFor(productId: string, sideId: string) {
  return `${productId}:${sideId}`;
}

function clamp(area: PrintArea): PrintArea {
  const width = Math.min(100, Math.max(4, area.width));
  const height = Math.min(100, Math.max(4, area.height));
  const left = Math.min(100 - width, Math.max(0, area.left));
  const top = Math.min(100 - height, Math.max(0, area.top));
  return { left, top, width, height };
}

/** All staff-set print-area overrides, keyed "{productId}:{sideId}" -- same for every color. */
export async function getDesignerPrintAreas(): Promise<Record<string, PrintArea>> {
  const sql = await db();
  const rows = await sql`select key, left_pct, top_pct, width_pct, height_pct from designer_print_areas`;
  return Object.fromEntries(
    rows.map((r) => [
      r.key as string,
      { left: Number(r.left_pct), top: Number(r.top_pct), width: Number(r.width_pct), height: Number(r.height_pct) },
    ]),
  );
}

/** Same as getDesignerPrintAreas, but only for the given products -- for a page that only ever needs one or a handful, not the whole catalog. */
export async function getDesignerPrintAreasFor(productIds: string[]): Promise<Record<string, PrintArea>> {
  if (!productIds.length) return {};
  const sql = await db();
  const rows = await sql`
    select key, left_pct, top_pct, width_pct, height_pct from designer_print_areas
    where split_part(key, ':', 1) = any(${productIds})`;
  return Object.fromEntries(
    rows.map((r) => [
      r.key as string,
      { left: Number(r.left_pct), top: Number(r.top_pct), width: Number(r.width_pct), height: Number(r.height_pct) },
    ]),
  );
}

export async function setDesignerPrintArea(productId: string, sideId: string, area: PrintArea) {
  await findSide(productId, sideId);
  const clamped = clamp(area);
  const key = keyFor(productId, sideId);
  const sql = await db();
  await sql`
    insert into designer_print_areas (key, left_pct, top_pct, width_pct, height_pct)
    values (${key}, ${clamped.left}, ${clamped.top}, ${clamped.width}, ${clamped.height})
    on conflict (key) do update set
      left_pct = excluded.left_pct,
      top_pct = excluded.top_pct,
      width_pct = excluded.width_pct,
      height_pct = excluded.height_pct,
      updated_at = now()`;
  return { key, area: clamped };
}

export async function resetDesignerPrintArea(productId: string, sideId: string) {
  await findSide(productId, sideId);
  const key = keyFor(productId, sideId);
  const sql = await db();
  await sql`delete from designer_print_areas where key = ${key}`;
}
