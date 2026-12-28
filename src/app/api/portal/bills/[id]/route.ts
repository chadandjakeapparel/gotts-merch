import { deleteBill, updateBill } from "@/lib/portal/bills";
import { handle, int, readJson } from "@/lib/portal/http";
import { toBillInput } from "@/lib/portal/inputs";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "purchase-orders" }, async () => {
    const id = int((await params).id);
    const body = await readJson(request);
    await updateBill(id, toBillInput(body));
    return {};
  });
}

export async function DELETE(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "purchase-orders" }, async () => {
    await deleteBill(int((await params).id));
    return {};
  });
}
