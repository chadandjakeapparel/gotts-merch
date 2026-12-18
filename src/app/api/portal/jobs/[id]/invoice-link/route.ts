import { handle, int, PortalError } from "@/lib/portal/http";
import { getOrCreateInvoiceToken } from "@/lib/portal/jobs";

type Params = { params: Promise<{ id: string }> };

/** The public, no-login link a customer can open to view this job's invoice and pay it -- generated on first request. */
export async function GET(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "jobs" }, async () => {
    const id = int((await params).id);
    if (!Number.isFinite(id)) throw new PortalError("That job no longer exists.", 404);
    const token = await getOrCreateInvoiceToken(id);
    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://gottsmerch.com").replace(/\/$/, "");
    return { url: `${siteUrl}/invoice/${token}` };
  });
}
