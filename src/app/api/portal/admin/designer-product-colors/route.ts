import {
  addDesignerProductColor,
  removeDesignerProductColorOverride,
  renameDesignerProductColor,
} from "@/lib/portal/designer-product-colors";
import { handle, readJson, text } from "@/lib/portal/http";

export async function POST(request: Request) {
  return handle(request, { staff: true, area: "designer-products" }, async () => {
    const body = await readJson(request);
    const productId = text(body.productId, 40);
    const name = text(body.name, 60);
    const hex = text(body.hex, 20);
    const color = await addDesignerProductColor(productId, name, hex);
    return { color };
  });
}

export async function PUT(request: Request) {
  return handle(request, { staff: true, area: "designer-products" }, async () => {
    const body = await readJson(request);
    const productId = text(body.productId, 40);
    const colorId = text(body.colorId, 40);
    const name = text(body.name, 60);
    const hex = text(body.hex, 20);
    const color = await renameDesignerProductColor(productId, colorId, name, hex);
    return { color };
  });
}

export async function DELETE(request: Request) {
  return handle(request, { staff: true, area: "designer-products" }, async () => {
    const body = await readJson(request);
    const productId = text(body.productId, 40);
    const colorId = text(body.colorId, 40);
    await removeDesignerProductColorOverride(productId, colorId);
    return {};
  });
}
