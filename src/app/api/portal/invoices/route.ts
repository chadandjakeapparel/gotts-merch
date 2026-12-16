import { handle } from "@/lib/portal/http";
import { listInvoiceLedger } from "@/lib/portal/invoices";

export async function GET(request: Request) {
  return handle(request, { staff: true, area: "invoices" }, async () => {
    const invoices = await listInvoiceLedger();
    return { invoices };
  });
}
