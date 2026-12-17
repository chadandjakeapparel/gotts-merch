import { handle } from "@/lib/portal/http";
import { syncCustomersToMercury } from "@/lib/portal/invoices";

export const maxDuration = 60;

/** Finds or creates a batch of Mercury customer records for portal customers that don't have one yet. Call repeatedly while the response's `remaining` is nonzero. */
export async function POST(request: Request) {
  return handle(request, { staff: true, area: "invoices" }, async () => {
    return syncCustomersToMercury();
  });
}
