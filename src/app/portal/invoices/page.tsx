import { redirect } from "next/navigation";
import { AccessDenied } from "@/components/portal/access-denied";
import { InvoicesApp } from "@/components/portal/invoices-app";
import { PortalHeader } from "@/components/portal/portal-header";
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
          <AccessDenied area="Invoices & Ledger" />
        </main>
      </div>
    );
  }

  let invoices: Awaited<ReturnType<typeof listInvoiceLedger>> = [];
  let loadError = "";
  try {
    invoices = await listInvoiceLedger();
  } catch (error) {
    console.error("[portal]", error);
    loadError = "Invoices couldn't be loaded. Refresh the page to try again.";
  }

  return (
    <div className="portal">
      <PortalHeader current="invoices" viewer={await toViewer(user)} />
      <main className="portal-main">
        <InvoicesApp initialInvoices={invoices} loadError={loadError} />
      </main>
    </div>
  );
}
