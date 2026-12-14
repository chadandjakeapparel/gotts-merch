import { deleteJobPayment } from "@/lib/portal/jobs";
import { handle, int } from "@/lib/portal/http";

type Params = { params: Promise<{ id: string; paymentId: string }> };

/** Deletes a stale or mistaken payment link. Refused for one that's already been paid. */
export async function DELETE(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "jobs" }, async () => {
    const { id, paymentId } = await params;
    await deleteJobPayment(int(id), int(paymentId));
    return {};
  });
}
