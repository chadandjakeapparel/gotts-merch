import { listAccountsPayable } from "@/lib/portal/bills";
import { handle } from "@/lib/portal/http";

export async function GET(request: Request) {
  return handle(request, { staff: true, area: "purchase-orders" }, async () => {
    const vendors = await listAccountsPayable();
    return { vendors };
  });
}
