import { redirect } from "next/navigation";
import { PurchaseOrdersApp } from "@/components/portal/purchase-orders-app";
import { AccessDenied } from "@/components/portal/access-denied";
import { PortalHeader } from "@/components/portal/portal-header";
import { getBusinessInfo } from "@/lib/portal/business-info";
import { listCustomers } from "@/lib/portal/customers";
import { listJobs } from "@/lib/portal/jobs";
import { listPurchaseOrders } from "@/lib/portal/purchase-orders";
import { can } from "@/lib/portal/permissions";
import { listShipToAddressPresets } from "@/lib/portal/ship-to-addresses";
import { requireUser, toViewer } from "@/lib/portal/session";
import type { Address } from "@/lib/portal/types";
import { listVendors } from "@/lib/portal/vendors";

export const dynamic = "force-dynamic";

export default async function PurchaseOrdersPage() {
  const user = await requireUser();
  if (user.role !== "staff") redirect("/portal");

  if (!(await can(user, "purchase-orders"))) {
    return (
      <div className="portal">
        <PortalHeader current="purchase-orders" viewer={await toViewer(user)} />
        <main className="portal-main">
          <AccessDenied area="Purchase Orders" />
        </main>
      </div>
    );
  }

  let purchaseOrders: Awaited<ReturnType<typeof listPurchaseOrders>> = [];
  let vendors: Awaited<ReturnType<typeof listVendors>> = [];
  let jobs: Awaited<ReturnType<typeof listJobs>> = [];
  let customers: Awaited<ReturnType<typeof listCustomers>> = [];
  let shipToAddressPresets: Awaited<ReturnType<typeof listShipToAddressPresets>> = [];
  let loadError = "";
  try {
    [purchaseOrders, vendors, jobs, customers, shipToAddressPresets] = await Promise.all([
      listPurchaseOrders(),
      listVendors(),
      listJobs(),
      listCustomers(),
      listShipToAddressPresets(),
    ]);
  } catch (error) {
    console.error("[portal]", error);
    loadError = "Purchase orders couldn't be loaded. Refresh the page to try again.";
  }

  const business = await getBusinessInfo();
  const defaultShipToAddress: Address = {
    name: business.businessName || "Gotts Merch",
    line1: business.address.line1,
    line2: business.address.line2,
    city: business.address.city,
    state: business.address.state,
    zip: business.address.zip,
    country: "US",
  };

  return (
    <div className="portal">
      <PortalHeader current="purchase-orders" viewer={await toViewer(user)} />
      <main className="portal-main">
        <PurchaseOrdersApp
          customers={customers}
          defaultShipToAddress={defaultShipToAddress}
          initialPurchaseOrders={purchaseOrders}
          initialShipToAddressPresets={shipToAddressPresets}
          initialVendors={vendors}
          jobs={jobs}
          loadError={loadError}
        />
      </main>
    </div>
  );
}
