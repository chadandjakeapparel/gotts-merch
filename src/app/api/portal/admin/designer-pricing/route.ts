import { getDesignerPricing, getDesignerPricingSyncState, updateDesignerPricing } from "@/lib/portal/designer-pricing";
import { handle, readJson } from "@/lib/portal/http";

export async function GET(request: Request) {
  return handle(request, { staff: true, area: "designer-pricing" }, async () => {
    const [pricing, sync] = await Promise.all([getDesignerPricing(), getDesignerPricingSyncState()]);
    return { pricing, lastSyncedAt: sync.lastSyncedAt };
  });
}

export async function PATCH(request: Request) {
  return handle(request, { staff: true, area: "designer-pricing" }, async () => {
    const body = await readJson(request);
    const pricing = await updateDesignerPricing(body.pricing);
    return { pricing };
  });
}
