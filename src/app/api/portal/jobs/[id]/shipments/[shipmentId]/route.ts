import { deleteJobShipment } from "@/lib/portal/jobs";
import { handle, int } from "@/lib/portal/http";

type Params = { params: Promise<{ id: string; shipmentId: string }> };

export async function DELETE(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "jobs" }, async () => {
    const { id, shipmentId } = await params;
    await deleteJobShipment(int(id), int(shipmentId));
    return {};
  });
}
