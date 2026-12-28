import { recordAudit } from "@/lib/portal/audit";
import { syncBillsToMercury } from "@/lib/portal/bills";
import { handle } from "@/lib/portal/http";

// Posting many entries one at a time (see syncBillsToMercury) can run long; give it more room than the default function timeout.
export const maxDuration = 60;

/** Posts or corrects a batch of pending Mercury Books bills. Call repeatedly while the response's `remaining` is nonzero. */
export async function POST(request: Request) {
  return handle(request, { staff: true, area: "purchase-orders" }, async ({ user }) => {
    const result = await syncBillsToMercury();
    if (result.posted || result.errors.length) {
      await recordAudit(user, "mercury.sync_bills", `Posted ${result.posted} bill(s) to Mercury Books${result.errors.length ? `, ${result.errors.length} error(s)` : ""}`, result);
    }
    return result;
  });
}
