import { parseJobPaymentOverride, setJobPaymentOverride } from "@/lib/portal/jobs";
import { handle, int, readJson } from "@/lib/portal/http";

type Params = { params: Promise<{ id: string }> };

/** Sets or clears the Job Board's manual Paid/Not Paid override, without needing the job's other fields. */
export async function PATCH(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "jobs" }, async ({ user }) => {
    const id = int((await params).id);
    const body = await readJson(request);
    await setJobPaymentOverride(id, parseJobPaymentOverride(body.paymentOverride), user.name || user.email);
    return {};
  });
}
