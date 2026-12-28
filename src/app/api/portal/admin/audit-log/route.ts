import { listAuditLog } from "@/lib/portal/audit";
import { handle } from "@/lib/portal/http";

/** Never delegable -- same precedent as Roles & Permissions: letting a restricted login read who-did-what would defeat the point of an audit trail. */
export async function GET(request: Request) {
  return handle(request, { adminOnly: true }, async () => ({ entries: await listAuditLog() }));
}
