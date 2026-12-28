import { getPurchaseOrder, poLabel, requirePurchaseOrderFile } from "@/lib/portal/purchase-orders";
import { handle, int, PortalError } from "@/lib/portal/http";
import { sendFileToMercuryBillPay } from "@/lib/portal/mercury-bill-pay";
import { getVendor } from "@/lib/portal/vendors";

type Params = { params: Promise<{ id: string; fileId: string }> };

export async function POST(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "purchase-orders" }, async ({ user }) => {
    const { id, fileId } = await params;
    const poId = int(id);
    const po = await getPurchaseOrder(poId);
    if (!po) throw new PortalError("That purchase order no longer exists.", 404);
    const file = await requirePurchaseOrderFile(poId, int(fileId));
    const vendor = po.vendorId ? await getVendor(po.vendorId) : null;

    const send = await sendFileToMercuryBillPay({
      fileId: file.id,
      fileName: file.fileName,
      fileUrl: file.url,
      contextLabel: `PO #${poLabel(po.poNumber)}${vendor ? ` -- ${vendor.name}` : ""}`,
      sentBy: user.name || user.email,
    });
    return { send };
  });
}
