import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Nav } from "@/components/nav";
import { SiteFooter } from "@/components/site-footer";
import { Designer } from "@/components/designer/Designer";
import { getSiteContent } from "@/lib/content";
import { listAllDesignerProducts } from "@/lib/portal/designer-catalog-db";
import { getDesignerProductColors } from "@/lib/portal/designer-product-colors";
import { getDesignerPricing } from "@/lib/portal/designer-pricing";
import { getDesignerPrintAreasFor } from "@/lib/portal/designer-print-areas";
import { getDesignerProductImagesFor, getDesignerThumbnailImages, thumbnailKeysFor } from "@/lib/portal/designer-products";
import { getLatestDesignerDesign } from "@/lib/portal/designer-saved-designs";
import "@/styles/designer.css";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ token: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const content = await getSiteContent();
  return {
    title: `Your Saved Design | ${content.brandName}`,
    robots: { index: false, follow: false },
  };
}

export default async function SavedDesignPage({ params }: Params) {
  const { token } = await params;
  const saved = await getLatestDesignerDesign(token);
  if (!saved) notFound();

  const [content, products, pricing, colorOverrides] = await Promise.all([
    getSiteContent(),
    listAllDesignerProducts(),
    getDesignerPricing(),
    getDesignerProductColors(),
  ]);

  // Only the picker's thumbnails plus the saved design's own product load up
  // front; every other product's full image/print-area set is fetched lazily
  // once it's actually opened -- see Designer's fetch effect.
  const [thumbnailImages, savedProductImages, savedPrintAreas] = await Promise.all([
    getDesignerThumbnailImages(thumbnailKeysFor(products, colorOverrides)),
    getDesignerProductImagesFor([saved.design.productId]),
    getDesignerPrintAreasFor([saved.design.productId]),
  ]);
  const productImages = { ...thumbnailImages, ...savedProductImages };

  return (
    <div id="top">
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
        initialPrintAreaOverrides={savedPrintAreas}
        colorOverrides={colorOverrides}
        initialSaved={{
          token,
          design: saved.design,
          quantities: saved.quantities,
          rushId: saved.rushId,
          email: saved.email,
          name: saved.name,
        }}
      />
      <SiteFooter content={content} />
    </div>
  );
}
