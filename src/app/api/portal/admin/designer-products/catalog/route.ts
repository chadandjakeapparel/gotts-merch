import { createDesignerProduct, importDesignerProducts } from "@/lib/portal/designer-catalog-db";
import { getDesignerProductColors } from "@/lib/portal/designer-product-colors";
import { handle, PortalError, readJson } from "@/lib/portal/http";

function str(value: unknown, max = 400) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function sizes(value: unknown): string[] { // any list of strings (sizes, tags)
  return Array.isArray(value) ? value.map((v) => String(v)) : [];
}

/** Adds one staff-created product to the catalog, or many at once when the body carries `rows` (the CSV import). */
export async function POST(request: Request) {
  return handle(request, { staff: true, area: "designer-products" }, async () => {
    const body = await readJson(request);
    if (Array.isArray(body.rows)) {
      const rows = body.rows.map((r, i) => {
        if (!r || typeof r !== "object") throw new PortalError(`Row ${i + 1} could not be read.`);
        const row = r as Record<string, unknown>;
        return {
          name: str(row.name, 80),
          category: str(row.category, 40),
          description: str(row.description),
          sizes: sizes(row.sizes),
          itemNumber: str(row.itemNumber, 80),
          brand: str(row.brand, 80),
          taxCategory: str(row.taxCategory, 40),
          tags: sizes(row.tags),
          decoration: str(row.decoration, 20),
          color: str(row.color, 40),
        };
      });
      return await importDesignerProducts(rows);
    }
    const product = await createDesignerProduct({
      name: str(body.name, 80),
      category: str(body.category, 40),
      description: str(body.description),
      sizes: sizes(body.sizes),
      itemNumber: str(body.itemNumber, 80),
      brand: str(body.brand, 80),
      taxCategory: str(body.taxCategory, 40),
      tags: sizes(body.tags),
      decoration: str(body.decoration, 20),
      color: str(body.color, 40),
      colorHex: str(body.colorHex, 7),
      drawing: str(body.drawing, 20),
    });
    const colors = (await getDesignerProductColors())[product.id] ?? [];
    return { product, colors };
  });
}
