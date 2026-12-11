import { getCustomer } from "@/lib/portal/customers";
import { handle, int, PortalError } from "@/lib/portal/http";
import { getJob, requestJobPayment } from "@/lib/portal/jobs";

type Params = { params: Promise<{ id: string }> };

/** Creates a Stripe Checkout Session for this job's current line items and returns its URL. */
export async function POST(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "jobs" }, async ({ user }) => {
    const id = int((await params).id);
    const job = await getJob(id);
    if (!job) throw new PortalError("That job no longer exists.", 404);
    if (!job.customerId) throw new PortalError("This job has no customer to bill.");
    const customer = await getCustomer(job.customerId);
    if (!customer) throw new PortalError("This job's customer no longer exists.", 404);

    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://gottsmerch.com").replace(/\/$/, "");
    return await requestJobPayment(job, customer, siteUrl, user.name || user.email);
  });
}
