import { parseDelimited } from "./sheet";

export const DESIGNER_PRODUCT_TEMPLATE_HEADERS = ["Name", "Category", "Description", "Sizes"];

/** Sample rows shipped in the downloadable template, showing an apparel and a non-apparel product. */
export const DESIGNER_PRODUCT_TEMPLATE_EXAMPLE_ROWS = [
  ["Youth Tee", "Apparel", "Lightweight cotton crew neck, sized for kids", "XS, S, M, L"],
  ["Ceramic Mug", "Drinkware", "11oz mug with a wraparound print area", ""],
];

export interface DesignerProductSheetRow {
  name: string;
  category: string;
  description: string;
  sizes: string[];
}

/**
 * Reads Name, Category, Description, and a Sizes column (comma or
 * pipe-separated, e.g. "S, M, L, XL") -- a header row may reorder them.
 * Sizes is optional for a non-apparel product.
 */
export function parseDesignerProductSheet(text: string): { rows: DesignerProductSheetRow[]; errors: string[] } {
  const grid = parseDelimited(text);
  if (!grid.length) return { rows: [], errors: ["Nothing to import yet. Paste rows or choose a file."] };
  let cols = { name: 0, category: 1, description: 2, sizes: 3 };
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
    rows.push({ name, category, description: r[cols.description] || "", sizes });
  });
  return { rows, errors };
}
