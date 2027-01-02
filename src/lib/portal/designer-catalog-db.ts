import {
  APPAREL_COLORS,
  cleanDecoration,
  cleanSizeList,
  cleanTags,
  defaultDrawing,
  DRAWINGS,
  drawingSides,
  isApparel,
  PRODUCTS,
  type Drawing,
  type Product,
  type ProductSide,
} from "@/lib/designer-catalog";
import { db } from "./db";
import { PortalError } from "./http";
import { normalizeTaxCategory } from "./sales-tax";

type Row = Record<string, unknown>;

/** Front + Back only for a new apparel product -- staff can still upload Left/Right Sleeve photos later by hand-editing the print area tool if that product needs them; most don't. */
const APPAREL_DEFAULT_SIDES: ProductSide[] = [
  { id: "front", label: "Front", image: "/products/tee-front.svg", printArea: { left: 31, top: 24, width: 38, height: 50 } },
  { id: "back", label: "Back", image: "/products/tee-back.svg", printArea: { left: 31, top: 20, width: 38, height: 54 } },
];
const OTHER_DEFAULT_COLORS = [{ id: "natural", name: "Natural", hex: "#e8e3da" }];

function slugify(name: string) {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

/** Non-apparel products added before they had their own drawings show a T-shirt; give them the right one. */
function sidesOf(r: Row): [ProductSide, ...ProductSide[]] {
  const sides = r.sides as unknown as [ProductSide, ...ProductSide[]];
  const category = String(r.category);
  return !isApparel(category) && sides[0]?.image === "/products/tee-front.svg" ? drawingSides(defaultDrawing(category)) : sides;
}

function toProduct(r: Row): Product {
  return {
    id: String(r.id),
    name: String(r.name),
    category: String(r.category),
    description: String(r.description ?? ""),
    sizes: Array.isArray(r.sizes) ? (r.sizes as unknown[]).map(String) : [],
    // Colors live entirely in designer_product_colors for a staff-created product (seeded there at
    // creation time below) -- getDesignerProductColors() always has an entry for this id, so this
    // placeholder is never read as-is.
    colors: [],
    sides: sidesOf(r),
    tags: Array.isArray(r.tags) ? cleanTags(r.tags) : [],
    decoration: cleanDecoration(r.decoration) ?? "Printed",
  };
}

/** Every staff-created product, oldest first. */
export async function listDbDesignerProducts(): Promise<Product[]> {
  const sql = await db();
  const rows = await sql`select * from designer_products order by created_at`;
  return rows.map(toProduct);
}

interface ProductOverride {
  name: string;
  itemNumber: string;
  brand: string;
  taxCategory: string;
  tags: string[] | null;
  decoration: string;
  sizes: string[] | null;
}

async function getProductOverrides(): Promise<Record<string, ProductOverride>> {
  const sql = await db();
  const rows = await sql`select product_id, name, item_number, brand, tax_category, tags, decoration, sizes from designer_product_overrides`;
  const out: Record<string, ProductOverride> = {};
  for (const r of rows) {
    out[String(r.product_id)] = {
      name: String(r.name),
      itemNumber: String(r.item_number),
      brand: String(r.brand),
      taxCategory: String(r.tax_category),
      tags: Array.isArray(r.tags) ? cleanTags(r.tags) : null,
      decoration: String(r.decoration),
      sizes: Array.isArray(r.sizes) ? r.sizes.map(String) : null,
    };
  }
  return out;
}

function withOverride(p: Product, overrides: Record<string, ProductOverride>): Product {
  const o = overrides[p.id];
  if (!o) return p;
  return {
    ...p,
    name: o.name || p.name,
    itemNumber: o.itemNumber || p.itemNumber,
    brand: o.brand || p.brand,
    taxCategory: o.taxCategory || p.taxCategory,
    tags: o.tags ?? p.tags,
    decoration: cleanDecoration(o.decoration) ?? p.decoration,
    sizes: o.sizes ?? p.sizes,
  };
}

/** The full catalog a customer or staff screen should ever show: the handful of built-in products, plus every one staff have added, with any staff rename/item-number/brand edit applied. */
export async function listAllDesignerProducts(): Promise<Product[]> {
  const [base, overrides] = await Promise.all([
    listDbDesignerProducts().then((dbProducts) => [...PRODUCTS, ...dbProducts]),
    getProductOverrides(),
  ]);
  return base.map((p) => withOverride(p, overrides));
}

/** Renames a product, or sets its item number/brand/tax category/sizes -- works for a built-in product (which has no row of its own) the same way as a staff-created one. */
export async function setDesignerProductOverride(
  productId: string,
  input: { name: string; itemNumber: string; brand: string; taxCategory: string; tags?: unknown[]; decoration?: string; sizes?: unknown[] },
): Promise<Product> {
  const base = [...PRODUCTS, ...(await listDbDesignerProducts())].find((p) => p.id === productId);
  if (!base) throw new PortalError("Unknown product.", 404);
  const sizes = input.sizes ? cleanSizeList(input.sizes, base.category) : null;
  if (sizes && !sizes.length && isApparel(base.category)) throw new PortalError("Pick at least one size.");
  const name = input.name.trim().slice(0, 80);
  if (!name) throw new PortalError("Give the product a name.");
  const itemNumber = input.itemNumber.trim().slice(0, 80);
  const brand = input.brand.trim().slice(0, 80);
  const taxCategory = normalizeTaxCategory(input.taxCategory);
  const sql = await db();
  const tags = input.tags ? cleanTags(input.tags) : null;
  const decoration = cleanDecoration(input.decoration) ?? "";
  const [row] = await sql`
    insert into designer_product_overrides (product_id, name, item_number, brand, tax_category, tags, decoration, sizes)
    values (${productId}, ${name}, ${itemNumber}, ${brand}, ${taxCategory}, ${tags ? sql.json(tags) : null}, ${decoration},
      ${sizes ? sql.json(sizes) : null})
    on conflict (product_id) do update set
      name = excluded.name, item_number = excluded.item_number, brand = excluded.brand,
      tax_category = excluded.tax_category, tags = coalesce(excluded.tags, designer_product_overrides.tags),
      decoration = coalesce(nullif(excluded.decoration, ''), designer_product_overrides.decoration),
      sizes = coalesce(excluded.sizes, designer_product_overrides.sizes), updated_at = now()
    returning tags, decoration, sizes`;
  return {
    ...base,
    name,
    itemNumber,
    brand,
    taxCategory,
    tags: Array.isArray(row?.tags) ? cleanTags(row.tags) : base.tags,
    decoration: cleanDecoration(row?.decoration) ?? base.decoration,
    sizes: Array.isArray(row?.sizes) ? row.sizes.map(String) : base.sizes,
  };
}

/** Changes only how products are decorated, leaving their names and other edits as they were. */
export async function setProductDecorations(changes: Record<string, unknown>): Promise<void> {
  const known = new Set([...PRODUCTS, ...(await listDbDesignerProducts())].map((p) => p.id));
  const sql = await db();
  for (const [productId, value] of Object.entries(changes)) {
    const decoration = cleanDecoration(value);
    if (!decoration || !known.has(productId)) continue;
    await sql`
      insert into designer_product_overrides (product_id, decoration) values (${productId}, ${decoration})
      on conflict (product_id) do update set decoration = excluded.decoration, updated_at = now()`;
  }
}

export interface NewDesignerProductInput {
  name: string;
  category: string;
  description: string;
  sizes: string[];
  itemNumber?: string;
  brand?: string;
  taxCategory?: string;
  tags?: string[];
  decoration?: string;
  /** The one color or finish a non-apparel product comes in, e.g. "Frosted". */
  color?: string;
  colorHex?: string;
  /** Which plain drawing a non-apparel product starts with; see DRAWINGS. */
  drawing?: string;
}

async function uniqueProductId(name: string): Promise<string> {
  const base = slugify(name) || "product";
  const sql = await db();
  const existing = new Set([
    ...PRODUCTS.map((p) => p.id),
    ...(await sql`select id from designer_products`).map((r) => String(r.id)),
  ]);
  let id = base;
  let n = 2;
  while (existing.has(id)) id = `${base}-${n++}`;
  return id;
}

function starterColors(input: NewDesignerProductInput, category: string) {
  if (isApparel(category)) return APPAREL_COLORS;
  const name = (input.color ?? "").trim().slice(0, 40);
  if (!name) return OTHER_DEFAULT_COLORS;
  const hex = /^#[0-9a-f]{6}$/i.test(input.colorHex ?? "") ? (input.colorHex as string).toLowerCase() : "#eef2f4";
  return [{ id: slugify(name) || "natural", name, hex }];
}

async function seedStarterColors(productId: string, starter: typeof APPAREL_COLORS) {
  const sql = await db();
  for (const [i, c] of starter.entries()) {
    await sql`
      insert into designer_product_colors (product_id, color_id, name, hex, sort_order)
      values (${productId}, ${c.id}, ${c.name}, ${c.hex}, ${i})
      on conflict (product_id, color_id) do nothing`;
  }
}

/** Adds one staff-created product -- its own sides/sizes, plus a starter color list seeded into the same override table the built-in products use. */
export async function createDesignerProduct(input: NewDesignerProductInput): Promise<Product> {
  const name = input.name.trim().slice(0, 80);
  if (!name) throw new PortalError("Give the product a name.");
  const category = (input.category.trim() || "Apparel").slice(0, 40);
  const description = input.description.trim().slice(0, 400);
  const sizes = cleanSizeList(input.sizes, category);
  const drawing = input.drawing && input.drawing in DRAWINGS ? (input.drawing as Drawing) : defaultDrawing(category);
  const sides = isApparel(category) ? APPAREL_DEFAULT_SIDES : drawingSides(drawing);

  const id = await uniqueProductId(name);
  // sides/sizes are plain serializable JSON, but as named interfaces they don't
  // structurally match sql.json()'s recursive JSONValue type -- round-tripping
  // through JSON gives them back as plain `any` (same fix as designer-saved-designs.ts).
  const sidesJson = JSON.parse(JSON.stringify(sides));
  const sql = await db();
  const [row] = await sql`
    insert into designer_products (id, name, category, description, sizes, sides, tags, decoration)
    values (${id}, ${name}, ${category}, ${description}, ${sql.json(sizes)}, ${sql.json(sidesJson)}, ${sql.json(cleanTags(input.tags ?? []))},
      ${cleanDecoration(input.decoration) ?? "Printed"})
    returning *`;
  await seedStarterColors(id, starterColors(input, category));
  const itemNumber = (input.itemNumber ?? "").trim().slice(0, 80);
  const brand = (input.brand ?? "").trim().slice(0, 80);
  const taxCategory = normalizeTaxCategory(input.taxCategory);
  if (itemNumber || brand || taxCategory) {
    await sql`
      insert into designer_product_overrides (product_id, item_number, brand, tax_category)
      values (${id}, ${itemNumber}, ${brand}, ${taxCategory})
      on conflict (product_id) do update set
        item_number = excluded.item_number, brand = excluded.brand, tax_category = excluded.tax_category, updated_at = now()`;
  }
  return { ...toProduct(row), itemNumber, brand, taxCategory };
}

export interface DesignerProductImportRow {
  name: string;
  category: string;
  description: string;
  sizes: string[];
  itemNumber?: string;
  brand?: string;
  taxCategory?: string;
  tags?: string[];
  decoration?: string;
  color?: string;
}

/** Bulk version of createDesignerProduct, for the CSV import -- every row that parses becomes a brand-new product (there's nothing to "update": a row has no id to match an existing product against). */
export async function importDesignerProducts(rows: DesignerProductImportRow[]): Promise<{ created: number }> {
  let created = 0;
  for (const row of rows) {
    await createDesignerProduct(row);
    created++;
  }
  return { created };
}
