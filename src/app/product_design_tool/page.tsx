import type { Metadata } from "next";
import { Nav } from "@/components/nav";
import { SiteFooter } from "@/components/site-footer";
import { Designer } from "@/components/designer/Designer";
import { getSiteContent } from "@/lib/content";
import { getDesignerPricing } from "@/lib/portal/designer-pricing";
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
  const [content, pricing, productImages] = await Promise.all([
    getSiteContent(),
    getDesignerPricing(),
    getDesignerProductImages(),
  ]);

  return (
    <div id="top">
      <Nav
        brandName={content.brandName}
        logoUrl={content.logoUrl}
        productCategories={content.productCategories}
        shopUrl={content.shopUrl}
      />
      <Designer initialPricing={pricing} productImages={productImages} />
      <SiteFooter content={content} />
    </div>
  );
}
