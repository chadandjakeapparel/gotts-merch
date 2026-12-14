import { renderToBuffer } from "@react-pdf/renderer";
import { getSiteContent } from "@/lib/content";
import { getBusinessInfo } from "@/lib/portal/business-info";
import { getUser } from "@/lib/portal/auth";
import { int } from "@/lib/portal/http";
import { getJob } from "@/lib/portal/jobs";
import { can } from "@/lib/portal/permissions";
import { PurchaseOrderPdfDocument } from "@/lib/portal/purchase-order-pdf";
import { getPurchaseOrder } from "@/lib/portal/purchase-orders";
import { getVendor } from "@/lib/portal/vendors";

type Params = { params: Promise<{ id: string }> };

/** A printable PDF of a purchase order, for staff to send to the vendor. */
export async function GET(request: Request, { params }: Params) {
  const user = await getUser();
  if (!user) return new Response("Your session has ended. Sign in again.", { status: 401 });
  if (user.role !== "staff") return new Response("Your account can't export purchase orders.", { status: 403 });
  if (!(await can(user, "purchase-orders"))) return new Response("Your role doesn't have access to this area.", { status: 403 });

  const id = int((await params).id);
  const purchaseOrder = await getPurchaseOrder(id);
  if (!purchaseOrder) return new Response("That purchase order no longer exists.", { status: 404 });
  if (!purchaseOrder.lines.length) return new Response("Add at least one line before exporting.", { status: 400 });
  if (!purchaseOrder.vendorId) return new Response("Choose a vendor before exporting.", { status: 400 });

  const [vendor, business, site, jobs] = await Promise.all([
    getVendor(purchaseOrder.vendorId),
    getBusinessInfo(),
    getSiteContent(),
    Promise.all(purchaseOrder.jobIds.map((jobId) => getJob(jobId))),
  ]);
  if (!vendor) return new Response("That vendor no longer exists.", { status: 404 });

  const buffer = await renderToBuffer(
    PurchaseOrderPdfDocument({ purchaseOrder, vendor, jobs: jobs.filter((j) => j != null), business, logoUrl: site.logoUrl }),
  );
  const fileName = `PO-GM${purchaseOrder.poNumber}.pdf`;
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${fileName}"`,
    },
  });
}
