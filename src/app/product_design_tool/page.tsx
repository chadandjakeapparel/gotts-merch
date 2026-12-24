import type { Metadata } from "next";
import { Nav } from "@/components/nav";
import { SiteFooter } from "@/components/site-footer";
import { Designer } from "@/components/designer/Designer";
import { getSiteContent } from "@/lib/content";
import { listAllDesignerProducts } from "@/lib/portal/designer-catalog-db";
import { getDesignerProductColors } from "@/lib/portal/designer-product-colors";
import { getDesignerPricing } from "@/lib/portal/designer-pricing";
import { getDesignerPrintAreas } from "@/lib/portal/designer-print-areas";
import { getDesignerProductImages } from "@/lib/portal/designer-products";
import "@/styles/designer.css";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const content = await getSiteContent();
  return {
    title: `Design Your Own | ${content.brandName}`,
    description:
      "Design your own t-shirts, hoodies and sweatshirts: add text, art and your own images, pick a color and see your price instantly.",
    alternates: { canonical: "/product_design_tool" },
  };
}

export default async function ProductDesignToolPage() {
  const [content, products, pricing, productImages, printAreaOverrides, colorOverrides] = await Promise.all([
    getSiteContent(),
    listAllDesignerProducts(),
    getDesignerPricing(),
    getDesignerProductImages(),
    getDesignerPrintAreas(),
    getDesignerProductColors(),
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
      <Designer
        products={products}
        initialPricing={pricing}
        productImages={productImages}
        printAreaOverrides={printAreaOverrides}
        colorOverrides={colorOverrides}
      />
      <SiteFooter content={content} />
    </div>
  );
}
