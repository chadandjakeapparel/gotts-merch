import type { Metadata } from "next";
import { Nav } from "@/components/nav";
import { SiteFooter } from "@/components/site-footer";
import { Designer } from "@/components/designer/Designer";
import { DEFAULT_PRODUCT_ID } from "@/lib/designer-catalog";
import { getSiteContent } from "@/lib/content";
import { listAllDesignerProducts } from "@/lib/portal/designer-catalog-db";
import { getDesignerProductColors } from "@/lib/portal/designer-product-colors";
import { getDesignerPricing } from "@/lib/portal/designer-pricing";
import { getDesignerPrintAreasFor } from "@/lib/portal/designer-print-areas";
import { getDesignerProductImagesFor, getDesignerThumbnailImages, thumbnailKeysFor } from "@/lib/portal/designer-products";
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
  const [content, products, pricing, colorOverrides] = await Promise.all([
    getSiteContent(),
    listAllDesignerProducts(),
    getDesignerPricing(),
    getDesignerProductColors(),
  ]);

  // Only the picker's thumbnails (one row per product) plus the starting
  // product's full image/print-area set load up front; every other product's
  // is fetched lazily once it's actually opened -- see Designer's fetch effect.
  const [thumbnailImages, defaultProductImages, defaultPrintAreas] = await Promise.all([
    getDesignerThumbnailImages(thumbnailKeysFor(products, colorOverrides)),
    getDesignerProductImagesFor([DEFAULT_PRODUCT_ID]),
    getDesignerPrintAreasFor([DEFAULT_PRODUCT_ID]),
  ]);
  const productImages = { ...thumbnailImages, ...defaultProductImages };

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
        initialProductImages={productImages}
        initialPrintAreaOverrides={defaultPrintAreas}
        colorOverrides={colorOverrides}
      />
      <SiteFooter content={content} />
    </div>
  );
}
