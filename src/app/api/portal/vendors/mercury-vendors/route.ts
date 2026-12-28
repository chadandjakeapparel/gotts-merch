import { handle } from "@/lib/portal/http";
import { listMercuryVendors } from "@/lib/portal/mercury";

/** Lists Mercury Books' existing vendors, for the vendor-link picker -- Mercury's API can't create vendors, only list ones already there. */
export async function GET(request: Request) {
  return handle(request, { staff: true, area: "purchase-orders" }, async () => {
    const vendors = await listMercuryVendors();
    return { vendors };
  });
}
