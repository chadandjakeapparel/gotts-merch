import { redirect } from "next/navigation";
import { AccessDenied } from "@/components/portal/access-denied";
import { PortalHeader } from "@/components/portal/portal-header";
import { SalesTaxApp } from "@/components/portal/sales-tax-app";
import { listCustomers } from "@/lib/portal/customers";
import { listExemptionRequests } from "@/lib/portal/exemption-requests";
import { getSalesTaxShippingPolicies, getSalesTaxStateSettings, listSalesTaxModeChanges } from "@/lib/portal/sales-tax";
import { requireUser, toViewer } from "@/lib/portal/session";
import { listAllTaxExemptions } from "@/lib/portal/tax-exemptions";

export const dynamic = "force-dynamic";

export default async function SalesTaxPage() {
  const user = await requireUser();
  if (user.role !== "staff") redirect("/portal");
  // Never delegable -- this governs whether any customer in FL or NY is charged tax at all,
  // whatever Roles & Permissions itself says.
  if ((user.staffRole ?? "admin") !== "admin") {
    return (
      <div className="portal">
        <PortalHeader current="sales-tax" viewer={await toViewer(user)} />
        <main className="portal-main">
          <AccessDenied area="Sales Tax" />
        </main>
      </div>
    );
  }
  const [settings, changes, shippingPolicies, exemptions, customers, exemptionRequests] = await Promise.all([
    getSalesTaxStateSettings(),
    listSalesTaxModeChanges(),
    getSalesTaxShippingPolicies(),
    listAllTaxExemptions(),
    listCustomers(),
    listExemptionRequests(),
  ]);
  return (
    <div className="portal">
      <PortalHeader current="sales-tax" viewer={await toViewer(user)} />
      <main className="portal-main">
        <SalesTaxApp
          initialChanges={changes}
          initialCustomers={customers}
          initialExemptionRequests={exemptionRequests}
          initialExemptions={exemptions}
          initialSettings={settings}
          initialShippingPolicies={shippingPolicies}
        />
      </main>
    </div>
  );
}
