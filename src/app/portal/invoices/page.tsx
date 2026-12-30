import { redirect } from "next/navigation";
import { AccessDenied } from "@/components/portal/access-denied";
import { InvoicesApp } from "@/components/portal/invoices-app";
import { PortalHeader } from "@/components/portal/portal-header";
import { listAuditLogByActions } from "@/lib/portal/audit";
import { listInvoiceLedger } from "@/lib/portal/invoices";
import { can } from "@/lib/portal/permissions";
import { requireUser, toViewer } from "@/lib/portal/session";

export const dynamic = "force-dynamic";

export default async function InvoicesPage() {
  const user = await requireUser();
  if (user.role !== "staff") redirect("/portal");

  if (!(await can(user, "invoices"))) {
    return (
      <div className="portal">
        <PortalHeader current="invoices" viewer={await toViewer(user)} />
        <main className="portal-main">
          <AccessDenied area="Finance" />
        </main>
      </div>
    );
  }

  let invoices: Awaited<ReturnType<typeof listInvoiceLedger>> = [];
  let syncLog: Awaited<ReturnType<typeof listAuditLogByActions>> = [];
  let loadError = "";
  try {
    [invoices, syncLog] = await Promise.all([
      listInvoiceLedger(),
      listAuditLogByActions(["mercury.sync_invoices", "mercury.sync_customers"]),
    ]);
  } catch (error) {
    console.error("[portal]", error);
    loadError = "Invoices couldn't be loaded. Refresh the page to try again.";
  }

  return (
    <div className="portal">
      <PortalHeader current="invoices" viewer={await toViewer(user)} />
      <main className="portal-main">
        <InvoicesApp initialInvoices={invoices} initialSyncLog={syncLog} loadError={loadError} />
      </main>
    </div>
  );
}
