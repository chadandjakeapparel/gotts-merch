import type { Metadata } from "next";
import { Nav } from "@/components/nav";
import { SiteFooter } from "@/components/site-footer";
import { CartApp } from "@/components/designer/CartApp";
import { getSiteContent } from "@/lib/content";
import { getDesignerPrintAreas } from "@/lib/portal/designer-print-areas";
import { getDesignerProductImages } from "@/lib/portal/designer-products";
import "@/styles/designer.css";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const content = await getSiteContent();
  return {
    title: `Your Cart | ${content.brandName}`,
    alternates: { canonical: "/cart" },
    robots: { index: false },
  };
}

export default async function CartPage() {
  const [content, productImages, printAreaOverrides] = await Promise.all([
    getSiteContent(),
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
      <CartApp productImages={productImages} printAreaOverrides={printAreaOverrides} />
      <SiteFooter content={content} />
    </div>
  );
}
