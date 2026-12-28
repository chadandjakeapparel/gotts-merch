import { redirect } from "next/navigation";
import { AccessDenied } from "@/components/portal/access-denied";
import { AuditLogApp } from "@/components/portal/audit-log-app";
import { PortalHeader } from "@/components/portal/portal-header";
import { listAuditLog } from "@/lib/portal/audit";
import { requireUser, toViewer } from "@/lib/portal/session";

export const dynamic = "force-dynamic";

export default async function AuditLogPage() {
  const user = await requireUser();
  if (user.role !== "staff") redirect("/portal");
  // Never delegable -- same precedent as Roles & Permissions: letting a restricted login
  // read who-did-what would defeat the point of an audit trail.
  if ((user.staffRole ?? "admin") !== "admin") {
    return (
      <div className="portal">
        <PortalHeader current="audit-log" viewer={await toViewer(user)} />
        <main className="portal-main">
          <AccessDenied area="the audit log" />
        </main>
      </div>
    );
  }
  const entries = await listAuditLog();
  return (
    <div className="portal">
      <PortalHeader current="audit-log" viewer={await toViewer(user)} />
      <main className="portal-main">
        <AuditLogApp initialEntries={entries} />
      </main>
    </div>
  );
}
