import { recordAudit } from "@/lib/portal/audit";
import { handle } from "@/lib/portal/http";
import { syncCustomersToMercury } from "@/lib/portal/invoices";

export const maxDuration = 60;

/** Finds or creates a batch of Mercury customer records for portal customers that don't have one yet. Call repeatedly while the response's `remaining` is nonzero. */
export async function POST(request: Request) {
  return handle(request, { staff: true, area: "invoices" }, async ({ user }) => {
    const result = await syncCustomersToMercury();
    if (result.posted || result.errors.length) {
      await recordAudit(user, "mercury.sync_customers", `Synced ${result.posted} customer(s) to Mercury${result.errors.length ? `, ${result.errors.length} error(s)` : ""}`, result);
    }
    return result;
  });
}
