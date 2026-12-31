import { deleteShipToAddressPreset } from "@/lib/portal/ship-to-addresses";
import { handle, int } from "@/lib/portal/http";

type Params = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "purchase-orders" }, async () => {
    await deleteShipToAddressPreset(int((await params).id));
    return {};
  });
}
