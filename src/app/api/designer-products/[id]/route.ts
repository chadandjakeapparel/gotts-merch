import { NextResponse } from "next/server";
import { getDesignerProductColorsFor } from "@/lib/portal/designer-product-colors";
import { getDesignerPrintAreasFor } from "@/lib/portal/designer-print-areas";
import { getDesignerProductImagesFor } from "@/lib/portal/designer-products";

type Params = { params: Promise<{ id: string }> };

/**
 * Public (not staff-gated): one product's colors/print-area overrides/photo
 * overrides, for the designer, cart and checkout pages to fetch on demand
 * instead of every page load loading every product's -- same public-catalog
 * trust level as /product_design_tool itself.
 */
export async function GET(_request: Request, { params }: Params) {
  const { id } = await params;
  const [colorsByProduct, printAreas, images] = await Promise.all([
    getDesignerProductColorsFor([id]),
    getDesignerPrintAreasFor([id]),
    getDesignerProductImagesFor([id]),
  ]);
  return NextResponse.json({ colors: colorsByProduct[id] ?? [], printAreas, images });
}
