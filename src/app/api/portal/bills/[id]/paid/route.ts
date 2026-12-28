import { markBillPaid, markBillUnpaid } from "@/lib/portal/bills";
import { handle, int, PortalError, readJson, text } from "@/lib/portal/http";
import type { BillPaidMethod } from "@/lib/portal/types";

type Params = { params: Promise<{ id: string }> };

const METHODS: BillPaidMethod[] = ["mercury_card", "other"];

export async function PATCH(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "purchase-orders" }, async () => {
    const id = int((await params).id);
    const body = await readJson(request);
    const method = body.method;
    if (!METHODS.includes(method as BillPaidMethod)) throw new PortalError("Choose how this bill was paid.", 400);
    await markBillPaid(id, method as BillPaidMethod, text(body.note, 2000));
    return {};
  });
}

export async function DELETE(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "purchase-orders" }, async () => {
    await markBillUnpaid(int((await params).id));
    return {};
  });
}
