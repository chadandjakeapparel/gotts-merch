import { getBill, requireBillFile } from "@/lib/portal/bills";
import { handle, int, PortalError } from "@/lib/portal/http";
import { sendFileToMercuryBillPay } from "@/lib/portal/mercury-bill-pay";

type Params = { params: Promise<{ id: string; fileId: string }> };

export async function POST(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "purchase-orders" }, async ({ user }) => {
    const { id, fileId } = await params;
    const billId = int(id);
    const bill = await getBill(billId);
    if (!bill) throw new PortalError("That bill no longer exists.", 404);
    const file = await requireBillFile(billId, int(fileId));

    const send = await sendFileToMercuryBillPay({
      fileId: file.id,
      fileName: file.fileName,
      fileUrl: file.url,
      contextLabel: `Bill #${bill.id}${bill.vendorName ? ` -- ${bill.vendorName}` : ""}`,
      sentBy: user.name || user.email,
    });
    return { send };
  });
}
