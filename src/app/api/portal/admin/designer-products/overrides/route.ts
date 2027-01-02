import { setDesignerProductOverride } from "@/lib/portal/designer-catalog-db";
import { handle, readJson, text } from "@/lib/portal/http";

/** Renames a product, or sets its item number/brand/tax category -- works the same for a built-in product or a staff-created one. */
export async function PUT(request: Request) {
  return handle(request, { staff: true, area: "designer-products" }, async () => {
    const body = await readJson(request);
    const product = await setDesignerProductOverride(text(body.productId, 80), {
      name: text(body.name, 80),
      itemNumber: text(body.itemNumber, 80),
      brand: text(body.brand, 80),
      taxCategory: text(body.taxCategory, 40),
      tags: Array.isArray(body.tags) ? body.tags : undefined,
      decoration: text(body.decoration, 20),
      sizes: Array.isArray(body.sizes) ? body.sizes : undefined,
    });
    return { product };
  });
}
