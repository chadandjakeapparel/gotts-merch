import { listBillCategories } from "@/lib/portal/bills";
import { handle } from "@/lib/portal/http";

/** Lists Mercury Books' expense ledgers, for the category picker on a bill. */
export async function GET(request: Request) {
  return handle(request, { staff: true, area: "purchase-orders" }, async () => {
    const ledgers = await listBillCategories();
    return { ledgers };
  });
}
