import { redirect } from "next/navigation";
import { AccessDenied } from "@/components/portal/access-denied";
import { PortalHeader } from "@/components/portal/portal-header";
import { ReturnAuthorizationsApp } from "@/components/portal/return-authorizations-app";
import { can } from "@/lib/portal/permissions";
import { listReturnAuthorizations } from "@/lib/portal/return-authorizations";
import { requireUser, toViewer } from "@/lib/portal/session";
import { listVendors } from "@/lib/portal/vendors";

export const dynamic = "force-dynamic";

export default async function ReturnAuthorizationsPage() {
  const user = await requireUser();
  if (user.role !== "staff") redirect("/portal");

  if (!(await can(user, "purchase-orders"))) {
    return (
      <div className="portal">
        <PortalHeader current="return-authorizations" viewer={await toViewer(user)} />
        <main className="portal-main">
          <AccessDenied area="Return Authorizations" />
        </main>
      </div>
    );
  }

  let returnAuthorizations: Awaited<ReturnType<typeof listReturnAuthorizations>> = [];
  let vendors: Awaited<ReturnType<typeof listVendors>> = [];
  let loadError = "";
  try {
    [returnAuthorizations, vendors] = await Promise.all([listReturnAuthorizations(), listVendors()]);
  } catch (error) {
    console.error("[portal]", error);
    loadError = "Return authorizations couldn't be loaded. Refresh the page to try again.";
  }

  return (
    <div className="portal">
      <PortalHeader current="return-authorizations" viewer={await toViewer(user)} />
      <main className="portal-main">
        <ReturnAuthorizationsApp initialReturnAuthorizations={returnAuthorizations} loadError={loadError} vendors={vendors} />
      </main>
    </div>
  );
}
