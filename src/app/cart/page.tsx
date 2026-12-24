import type { Metadata } from "next";
import { Nav } from "@/components/nav";
import { SiteFooter } from "@/components/site-footer";
import { CartApp } from "@/components/designer/CartApp";
import { getSiteContent } from "@/lib/content";
import { listAllDesignerProducts } from "@/lib/portal/designer-catalog-db";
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
      <CartApp products={products} productImages={productImages} printAreaOverrides={printAreaOverrides} />
      <SiteFooter content={content} />
    </div>
  );
}
