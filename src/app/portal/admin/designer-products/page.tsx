import { redirect } from "next/navigation";
import { DesignerProductsApp } from "@/components/portal/designer-products-app";
import { AccessDenied } from "@/components/portal/access-denied";
import { PortalHeader } from "@/components/portal/portal-header";
import { listAllDesignerProducts } from "@/lib/portal/designer-catalog-db";
import { getDesignerProductColors } from "@/lib/portal/designer-product-colors";
import { getDesignerPrintAreas } from "@/lib/portal/designer-print-areas";
import { getDesignerProductImages } from "@/lib/portal/designer-products";
import { can } from "@/lib/portal/permissions";
import { requireUser, toViewer } from "@/lib/portal/session";

export const dynamic = "force-dynamic";

export default async function DesignerProductsPage() {
  const user = await requireUser();
  if (user.role !== "staff") redirect("/portal");

  if (!(await can(user, "designer-products"))) {
    return (
      <div className="portal">
        <PortalHeader current="designer-products" viewer={await toViewer(user)} />
        <main className="portal-main">
          <AccessDenied area="Designer Products" />
        </main>
      </div>
    );
  }
  const [products, images, printAreas, colors] = await Promise.all([
    listAllDesignerProducts(),
    getDesignerProductImages(),
    getDesignerPrintAreas(),
    getDesignerProductColors(),
  ]);
  return (
    <div className="portal">
      <PortalHeader current="designer-products" viewer={await toViewer(user)} />
      <main className="portal-main">
        <DesignerProductsApp
          initialProducts={products}
          initialImages={images}
          initialPrintAreas={printAreas}
          initialColors={colors}
        />
      </main>
    </div>
  );
}
