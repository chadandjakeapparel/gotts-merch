import { setJobProductionDate } from "@/lib/portal/jobs";
import { handle, int, readJson, text } from "@/lib/portal/http";

type Params = { params: Promise<{ id: string }> };

/** Sets a job's scheduled production date without needing its other fields -- used by the Calendar view's click-to-schedule and drag-to-reschedule. */
export async function PATCH(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "jobs" }, async ({ user }) => {
    const id = int((await params).id);
    const body = await readJson(request);
    await setJobProductionDate(id, text(body.productionDate, 20), user.name || user.email);
    return {};
  });
}
