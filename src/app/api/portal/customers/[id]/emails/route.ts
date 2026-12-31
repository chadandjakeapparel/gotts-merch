import { listCustomerEmails } from "@/lib/portal/customer-communication";
import { handle, int } from "@/lib/portal/http";

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "customers" }, async () => ({
    emails: await listCustomerEmails(int((await params).id)),
  }));
}
