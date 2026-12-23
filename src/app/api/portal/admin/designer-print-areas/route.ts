import {
  resetDesignerPrintArea,
  setDesignerPrintArea,
} from "@/lib/portal/designer-print-areas";
import { handle, PortalError, readJson, text } from "@/lib/portal/http";

function pct(value: unknown, field: string): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) throw new PortalError(`Invalid ${field}.`);
  return n;
}

export async function PUT(request: Request) {
  return handle(request, { staff: true, area: "designer-products" }, async () => {
    const body = await readJson(request);
    const productId = text(body.productId, 40);
    const side = text(body.side, 20);
    const area = {
      left: pct(body.left, "left"),
      top: pct(body.top, "top"),
      width: pct(body.width, "width"),
      height: pct(body.height, "height"),
    };
    return setDesignerPrintArea(productId, side, area);
  });
}

export async function DELETE(request: Request) {
  return handle(request, { staff: true, area: "designer-products" }, async () => {
    const body = await readJson(request);
    const productId = text(body.productId, 40);
    const side = text(body.side, 20);
    await resetDesignerPrintArea(productId, side);
    return {};
  });
}
