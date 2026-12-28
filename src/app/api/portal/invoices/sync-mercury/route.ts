import { recordAudit } from "@/lib/portal/audit";
import { handle } from "@/lib/portal/http";
import { syncInvoicesToMercury } from "@/lib/portal/invoices";

// Posting many entries one at a time (see syncInvoicesToMercury) can run long; give it more room than the default function timeout.
export const maxDuration = 60;

/** Posts or corrects a batch of pending Mercury Books invoices. Call repeatedly while the response's `remaining` is nonzero. */
export async function POST(request: Request) {
  return handle(request, { staff: true, area: "invoices" }, async ({ user }) => {
    const result = await syncInvoicesToMercury();
    if (result.posted || result.errors.length) {
      await recordAudit(user, "mercury.sync_invoices", `Posted ${result.posted} invoice(s) to Mercury Books${result.errors.length ? `, ${result.errors.length} error(s)` : ""}`, result);
    }
    return result;
  });
}
