import type { JobPaymentProvider } from "@/lib/portal/types";
import { getCustomer } from "@/lib/portal/customers";
import { handle, int, PortalError, readJson } from "@/lib/portal/http";
import { getJob, requestJobPayment } from "@/lib/portal/jobs";

type Params = { params: Promise<{ id: string }> };

/** Creates a payment link (PayPal by default, or Stripe if asked) for this job's current line items and returns its URL. */
export async function POST(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "jobs" }, async ({ user }) => {
    const id = int((await params).id);
    const job = await getJob(id);
    if (!job) throw new PortalError("That job no longer exists.", 404);
    if (!job.customerId) throw new PortalError("This job has no customer to bill.");
    const customer = await getCustomer(job.customerId);
    if (!customer) throw new PortalError("This job's customer no longer exists.", 404);

    const body = await readJson(request);
    const provider: JobPaymentProvider = body.provider === "stripe" ? "stripe" : "paypal";

    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://gottsmerch.com").replace(/\/$/, "");
    return await requestJobPayment(job, customer, siteUrl, user.name || user.email, provider);
  });
}
