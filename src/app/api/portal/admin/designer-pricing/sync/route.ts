import { getDesignerPricingSyncState, pushDesignerPricingToLovable } from "@/lib/portal/designer-pricing";
import { handle } from "@/lib/portal/http";

/** Lets staff push the current config to the designer right away, instead of waiting for the next daily cron run. */
export async function POST(request: Request) {
  return handle(request, { staff: true, area: "designer-pricing" }, async () => {
    await pushDesignerPricingToLovable();
    const sync = await getDesignerPricingSyncState();
    return { lastSyncedAt: sync.lastSyncedAt };
  });
}
