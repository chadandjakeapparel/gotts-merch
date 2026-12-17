import { handle } from "@/lib/portal/http";
import { syncInvoicesToMercury } from "@/lib/portal/invoices";

// Posting many entries one at a time (see syncInvoicesToMercury) can run long; give it more room than the default function timeout.
export const maxDuration = 60;

/** Posts a batch of pending invoice/payment journal entries to Mercury Books. Call repeatedly while the response's `remaining` is nonzero. */
export async function POST(request: Request) {
  return handle(request, { staff: true, area: "invoices" }, async () => {
    return syncInvoicesToMercury();
  });
}
