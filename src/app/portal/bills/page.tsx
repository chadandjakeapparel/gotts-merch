import { redirect } from "next/navigation";
import { AccessDenied } from "@/components/portal/access-denied";
import { BillsApp } from "@/components/portal/bills-app";
import { PortalHeader } from "@/components/portal/portal-header";
import { listBills } from "@/lib/portal/bills";
import { listJobs } from "@/lib/portal/jobs";
import { can } from "@/lib/portal/permissions";
import { requireUser, toViewer } from "@/lib/portal/session";
import { listVendors } from "@/lib/portal/vendors";
import { listCustomers } from "@/lib/portal/customers";

export const dynamic = "force-dynamic";

export default async function BillsPage() {
  const user = await requireUser();
  if (user.role !== "staff") redirect("/portal");

  if (!(await can(user, "purchase-orders"))) {
    return (
      <div className="portal">
        <PortalHeader current="bills" viewer={await toViewer(user)} />
        <main className="portal-main">
          <AccessDenied area="Bills" />
        </main>
      </div>
    );
  }

  let bills: Awaited<ReturnType<typeof listBills>> = [];
  let vendors: Awaited<ReturnType<typeof listVendors>> = [];
  let jobs: Awaited<ReturnType<typeof listJobs>> = [];
  let customers: Awaited<ReturnType<typeof listCustomers>> = [];
  let loadError = "";
  try {
    [bills, vendors, jobs, customers] = await Promise.all([listBills(), listVendors(), listJobs(), listCustomers()]);
  } catch (error) {
    console.error("[portal]", error);
    loadError = "Bills couldn't be loaded. Refresh the page to try again.";
  }

  return (
    <div className="portal">
      <PortalHeader current="bills" viewer={await toViewer(user)} />
      <main className="portal-main">
        <BillsApp customers={customers} initialBills={bills} jobs={jobs} loadError={loadError} vendors={vendors} />
      </main>
    </div>
  );
}
