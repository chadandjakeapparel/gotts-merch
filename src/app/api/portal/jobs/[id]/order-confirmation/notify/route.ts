import { getCustomer } from "@/lib/portal/customers";
import { handle, int, PortalError } from "@/lib/portal/http";
import { getJob, sendJobOrderConfirmation } from "@/lib/portal/jobs";

export const maxDuration = 30;

type Params = { params: Promise<{ id: string }> };

/** Emails the customer an order confirmation for a job staff entered directly -- online-checkout orders already send this automatically. */
export async function POST(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "jobs" }, async ({ user }) => {
    const id = int((await params).id);
    const job = await getJob(id);
    if (!job) throw new PortalError("That job no longer exists.", 404);
    if (!job.customerId) throw new PortalError("This job has no customer to notify.");
    const customer = await getCustomer(job.customerId);
    if (!customer) throw new PortalError("This job's customer no longer exists.", 404);

    await sendJobOrderConfirmation(job, customer, user.name || user.email);
    return {};
  });
}
