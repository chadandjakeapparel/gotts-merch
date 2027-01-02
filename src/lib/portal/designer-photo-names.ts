import type { Product, ProductSide } from "@/lib/designer-catalog";

/**
 * How product photos are named: "{style}_{color}_Model_{side}.ext", e.g.
 * "5000_Antique Cherry Red_Model_Back.jpg". Pure name handling only -- see
 * designer-products.ts for what happens to a matched file.
 */

/** Ignores case, spaces and punctuation, so "Left Sleeve" equals "left-sleeve". */
export function normalizeName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

type Styled = Pick<Product, "id" | "itemNumber">;

function styleOf(product: Styled): string {
  return product.itemNumber || product.id;
}

/** The style as file names carry it: the item number without its brand letters ("G5000" is "5000"). */
export function shortStyle(product: Styled): string {
  return styleOf(product).replace(/^[A-Za-z]+(?=\d)/, "");
}

/** Products a file's style refers to: an exact item number first, otherwise the item number without brand letters. */
export function productsForStyle<T extends Styled>(products: T[], style: string): T[] {
  const wanted = normalizeName(style);
  const exact = products.filter((p) => normalizeName(styleOf(p)) === wanted);
  return exact.length ? exact : products.filter((p) => normalizeName(shortStyle(p)) === wanted);
}

export type PhotoName = { style: string; color: string; side: string };

export function parsePhotoName(fileName: string): PhotoName | null {
  const parts = fileName.replace(/\.[a-zA-Z0-9]+$/, "").split("_").map((p) => p.trim());
  if (parts.length !== 4) return null;
  const [style = "", color = "", shot = "", side = ""] = parts;
  if (!style || !normalizeName(color) || shot.toLowerCase() !== "model" || !side) return null;
  return { style, color: color.replace(/\s+/g, " "), side };
}

export function sideNamed(product: Pick<Product, "sides">, side: string): ProductSide | undefined {
  const wanted = normalizeName(side);
  return product.sides.find((s) => normalizeName(s.id) === wanted || normalizeName(s.label) === wanted);
}

export function photoFileName(product: Styled, side: Pick<ProductSide, "label">, colorName: string, ext: string): string {
  const safe = (v: string) => v.replace(/[/\\_]+/g, "-");
  return `${safe(shortStyle(product))}_${safe(colorName)}_Model_${safe(side.label)}.${ext}`;
}
