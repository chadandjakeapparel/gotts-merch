import { listAuditLogByActions } from "@/lib/portal/audit";
import { handle } from "@/lib/portal/http";

export async function GET(request: Request) {
  return handle(request, { staff: true, area: "invoices" }, async () => {
    const entries = await listAuditLogByActions(["mercury.sync_invoices", "mercury.sync_customers"]);
    return { entries };
  });
}
