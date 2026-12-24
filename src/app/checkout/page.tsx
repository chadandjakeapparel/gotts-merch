import type { Metadata } from "next";
import { Nav } from "@/components/nav";
import { SiteFooter } from "@/components/site-footer";
import { CheckoutApp } from "@/components/designer/CheckoutApp";
import { getSiteContent } from "@/lib/content";
import { listAllDesignerProducts } from "@/lib/portal/designer-catalog-db";
import { getDesignerPrintAreas } from "@/lib/portal/designer-print-areas";
import { getDesignerProductImages } from "@/lib/portal/designer-products";
import "@/styles/designer.css";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const content = await getSiteContent();
  return {
    title: `Checkout | ${content.brandName}`,
    alternates: { canonical: "/checkout" },
    robots: { index: false },
  };
}

export default async function CheckoutPage() {
  const [content, products, productImages, printAreaOverrides] = await Promise.all([
    getSiteContent(),
    listAllDesignerProducts(),
    getDesignerProductImages(),
    getDesignerPrintAreas(),
  ]);

  return (
    <div id="top">
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      <Nav
        brandName={content.brandName}
        logoUrl={content.logoUrl}
        productCategories={content.productCategories}
        shopUrl={content.shopUrl}
      />
      <CheckoutApp products={products} productImages={productImages} printAreaOverrides={printAreaOverrides} />
      <SiteFooter content={content} />
    </div>
  );
}
