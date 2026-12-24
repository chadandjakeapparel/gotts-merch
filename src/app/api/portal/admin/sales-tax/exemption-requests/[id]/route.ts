import { cancelExemptionRequest } from "@/lib/portal/exemption-requests";
import { handle, int } from "@/lib/portal/http";

type Params = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "customers" }, async () => {
    await cancelExemptionRequest(int((await params).id));
    return { ok: true };
  });
}
