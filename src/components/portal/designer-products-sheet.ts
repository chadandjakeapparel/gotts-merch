import { parseDelimited } from "./sheet";

export const DESIGNER_PRODUCT_TEMPLATE_HEADERS = ["Name", "Category", "Description", "Sizes", "Item Number", "Brand", "Tax Category", "Tags", "Decoration", "Color"];

/** Sample rows shipped in the downloadable template, showing an apparel and a non-apparel product. Color is only read for non-apparel rows. */
export const DESIGNER_PRODUCT_TEMPLATE_EXAMPLE_ROWS = [
  ["Youth Tee", "Apparel", "Lightweight cotton crew neck, sized for kids", "XS, S, M, L", "G500B", "Gildan", "clothing", "Activewear", "Printed", ""],
  ["Stadium Cup", "Drinkware", "Frosted shatterproof cup", "12 oz, 16 oz, 20 oz", "", "", "drinkware", "", "Printed", "Frosted"],
];

export interface DesignerProductSheetRow {
  name: string;
  category: string;
  description: string;
  sizes: string[];
  itemNumber: string;
  brand: string;
  taxCategory: string;
  tags: string[];
  decoration: string;
  color: string;
}

/**
 * Reads Name, Category, Description, a Sizes column (comma or pipe-separated,
 * e.g. "S, M, L, XL"), and optional Item Number / Brand / Tax Category
 * columns -- a header row may reorder them. All but Name are optional.
 */
export function parseDesignerProductSheet(text: string): { rows: DesignerProductSheetRow[]; errors: string[] } {
  const grid = parseDelimited(text);
  if (!grid.length) return { rows: [], errors: ["Nothing to import yet. Paste rows or choose a file."] };
  let cols = { name: 0, category: 1, description: 2, sizes: 3, itemNumber: 4, brand: 5, taxCategory: 6, tags: 7, decoration: 8, color: 9 };
  const h = grid[0].map((c) => c.toLowerCase());
  const header = h.some((c) => /^name$|category|description|size/.test(c));
  if (header) {
    const find = (re: RegExp, fallback: number) => {
      const i = h.findIndex((c) => re.test(c));
      return i >= 0 ? i : fallback;
    };
    cols = {
      name: find(/^name$|product/, 0),
      category: find(/category/, 1),
      description: find(/description/, 2),
      sizes: find(/size/, 3),
      itemNumber: find(/item|sku|number/, 4),
      brand: find(/brand|vendor/, 5),
      taxCategory: find(/tax\s*cat/, 6),
      tags: find(/tag|item type/, 7),
      decoration: find(/decorat/, 8),
      color: find(/colou?r|finish/, 9),
    };
    grid.shift();
  }

  const rows: DesignerProductSheetRow[] = [];
  const errors: string[] = [];
  grid.forEach((r, i) => {
    const n = i + 1 + (header ? 1 : 0);
    const name = r[cols.name] || "";
    if (!name.trim()) return void errors.push(`Row ${n}: needs a name.`);
    const category = r[cols.category] || "Apparel";
    const sizes = (r[cols.sizes] || "")
      .split(/[,|]/)
      .map((s) => s.trim())
      .filter(Boolean);
    rows.push({
      name,
      category,
      description: r[cols.description] || "",
      sizes,
      itemNumber: r[cols.itemNumber] || "",
      brand: r[cols.brand] || "",
      taxCategory: (r[cols.taxCategory] || "").trim().toLowerCase().replace(/[\s/-]+/g, "_"),
      // "&" appears inside tag names, so only commas, semicolons and pipes separate them.
      tags: (r[cols.tags] || "").split(/[,;|]/).map((t) => t.trim()).filter(Boolean),
      decoration: r[cols.decoration] || "",
      color: r[cols.color] || "",
    });
  });
  return { rows, errors };
}
