import { toReturnAuthorizationInput } from "@/lib/portal/inputs";
import { handle, int, readJson } from "@/lib/portal/http";
import { deleteReturnAuthorization, updateReturnAuthorization } from "@/lib/portal/return-authorizations";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "purchase-orders" }, async () => {
    const id = int((await params).id);
    const body = await readJson(request);
    await updateReturnAuthorization(id, toReturnAuthorizationInput(body));
    return {};
  });
}

export async function DELETE(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "purchase-orders" }, async () => {
    await deleteReturnAuthorization(int((await params).id));
    return {};
  });
}
