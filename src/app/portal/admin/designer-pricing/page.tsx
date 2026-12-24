import { redirect } from "next/navigation";
import { DesignerPricingApp } from "@/components/portal/designer-pricing-app";
import { AccessDenied } from "@/components/portal/access-denied";
import { PortalHeader } from "@/components/portal/portal-header";
import { listAllDesignerProducts } from "@/lib/portal/designer-catalog-db";
import { getDesignerPricing, getDesignerPricingSyncState } from "@/lib/portal/designer-pricing";
import { can } from "@/lib/portal/permissions";
import { requireUser, toViewer } from "@/lib/portal/session";

export const dynamic = "force-dynamic";

export default async function DesignerPricingPage() {
  const user = await requireUser();
  if (user.role !== "staff") redirect("/portal");

  if (!(await can(user, "designer-pricing"))) {
    return (
      <div className="portal">
        <PortalHeader current="designer-pricing" viewer={await toViewer(user)} />
        <main className="portal-main">
          <AccessDenied area="Designer Pricing" />
        </main>
      </div>
    );
  }
  const [pricing, sync, products] = await Promise.all([
    getDesignerPricing(),
    getDesignerPricingSyncState(),
    listAllDesignerProducts(),
  ]);
  return (
    <div className="portal">
      <PortalHeader current="designer-pricing" viewer={await toViewer(user)} />
      <main className="portal-main">
        <DesignerPricingApp products={products} initial={pricing} initialLastSyncedAt={sync.lastSyncedAt} />
      </main>
    </div>
  );
}
