import { addJobShipment } from "@/lib/portal/jobs";
import { handle, int, readJson, text } from "@/lib/portal/http";

type Params = { params: Promise<{ id: string }> };

/** Adds one tracking number to a job's shipment. */
export async function POST(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "jobs" }, async ({ user }) => {
    const id = int((await params).id);
    const body = await readJson(request);
    const shipment = await addJobShipment(id, text(body.trackingNumber, 100), text(body.carrier, 50), user.name || user.email);
    return { shipment };
  });
}
