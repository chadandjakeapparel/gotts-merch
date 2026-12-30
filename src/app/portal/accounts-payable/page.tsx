import { redirect } from "next/navigation";
import { AccessDenied } from "@/components/portal/access-denied";
import { AccountsPayableApp } from "@/components/portal/accounts-payable-app";
import { PortalHeader } from "@/components/portal/portal-header";
import { listAccountsPayable } from "@/lib/portal/bills";
import { can } from "@/lib/portal/permissions";
import { requireUser, toViewer } from "@/lib/portal/session";

export const dynamic = "force-dynamic";

export default async function AccountsPayablePage() {
  const user = await requireUser();
  if (user.role !== "staff") redirect("/portal");

  if (!(await can(user, "purchase-orders"))) {
    return (
      <div className="portal">
        <PortalHeader current="accounts-payable" viewer={await toViewer(user)} />
        <main className="portal-main">
          <AccessDenied area="Accounts Payable" />
        </main>
      </div>
    );
  }

  let vendors: Awaited<ReturnType<typeof listAccountsPayable>> = [];
  let loadError = "";
  try {
    vendors = await listAccountsPayable();
  } catch (error) {
    console.error("[portal]", error);
    loadError = "Accounts payable couldn't be loaded. Refresh the page to try again.";
  }

  return (
    <div className="portal">
      <PortalHeader current="accounts-payable" viewer={await toViewer(user)} />
      <main className="portal-main">
        <AccountsPayableApp initialVendors={vendors} loadError={loadError} />
      </main>
    </div>
  );
}
