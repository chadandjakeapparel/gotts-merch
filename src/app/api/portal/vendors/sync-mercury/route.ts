import { handle } from "@/lib/portal/http";
import { syncVendorsToMercury } from "@/lib/portal/vendors";

/** Auto-links every not-yet-linked vendor to a Mercury Books vendor of the same name, in one pass. */
export async function POST(request: Request) {
  return handle(request, { staff: true, area: "purchase-orders" }, async () => await syncVendorsToMercury());
}
