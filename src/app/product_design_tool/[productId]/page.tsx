import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Nav } from "@/components/nav";
import { SiteFooter } from "@/components/site-footer";
import { Designer } from "@/components/designer/Designer";
import { getSiteContent } from "@/lib/content";
import { isPriced } from "@/lib/designer-pricing";
import { listAllDesignerProducts } from "@/lib/portal/designer-catalog-db";
import { getDesignerProductColors } from "@/lib/portal/designer-product-colors";
import { getDesignerPricing } from "@/lib/portal/designer-pricing";
import { getDesignerPrintAreasFor } from "@/lib/portal/designer-print-areas";
import { getDesignerProductImagesFor, getDesignerThumbnailImages, thumbnailKeysFor } from "@/lib/portal/designer-products";
import "@/styles/designer.css";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ productId: string }> };

async function loadProduct(productId: string) {
  const products = await listAllDesignerProducts();
  return { products, product: products.find((p) => p.id === productId) ?? null };
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { productId } = await params;
  const [content, { product }, pricing] = await Promise.all([getSiteContent(), loadProduct(productId), getDesignerPricing()]);
  if (!product) return { title: `Not found | ${content.brandName}` };
  return {
    title: `Design Your Own ${product.name} | ${content.brandName}`,
    description: `Design your own ${product.name.toLowerCase()}: add text, art and your own images, pick a color and see your price instantly.`,
    alternates: { canonical: `/product_design_tool/${product.id}` },
    // Not for sale yet, so not worth a search result.
    robots: isPriced(pricing, product.id) ? undefined : { index: false },
  };
}

export default async function ProductDesignToolPage({ params }: Params) {
  const { productId } = await params;
  const { products, product } = await loadProduct(productId);
  if (!product) notFound();

  const [content, pricing, colorOverrides] = await Promise.all([
    getSiteContent(),
    getDesignerPricing(),
    getDesignerProductColors(),
  ]);

  // Only the picker's thumbnails (one row per product) plus the starting
  // product's full image/print-area set load up front; every other product's
  // is fetched lazily once it's actually opened -- see Designer's fetch effect.
  const [thumbnailImages, startingProductImages, startingPrintAreas] = await Promise.all([
    getDesignerThumbnailImages(thumbnailKeysFor(products, colorOverrides)),
    getDesignerProductImagesFor([product.id]),
    getDesignerPrintAreasFor([product.id]),
  ]);
  const productImages = { ...thumbnailImages, ...startingProductImages };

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
        initialPrintAreaOverrides={startingPrintAreas}
        colorOverrides={colorOverrides}
        initialProductId={product.id}
      />
      <SiteFooter content={content} />
    </div>
  );
}
