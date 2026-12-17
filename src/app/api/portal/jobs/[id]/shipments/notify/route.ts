import { getCustomer } from "@/lib/portal/customers";
import { handle, int, PortalError } from "@/lib/portal/http";
import { getJob, sendJobShipmentNotification } from "@/lib/portal/jobs";

export const maxDuration = 30;

type Params = { params: Promise<{ id: string }> };

/** Emails the customer their shipped items and tracking numbers for this job. */
export async function POST(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "jobs" }, async ({ user }) => {
    const id = int((await params).id);
    const job = await getJob(id);
    if (!job) throw new PortalError("That job no longer exists.", 404);
    if (!job.customerId) throw new PortalError("This job has no customer to notify.");
    const customer = await getCustomer(job.customerId);
    if (!customer) throw new PortalError("This job's customer no longer exists.", 404);

    await sendJobShipmentNotification(job, customer, user.name || user.email);
    return {};
  });
}
