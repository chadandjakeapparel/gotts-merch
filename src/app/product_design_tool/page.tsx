import type { Metadata } from "next";
import { customerSku, pricedBySize } from "@/lib/designer-catalog";
import { CatalogBrowser, type CatalogItem } from "@/components/designer/CatalogBrowser";
import { Nav } from "@/components/nav";
import { SiteFooter } from "@/components/site-footer";
import { getSiteContent } from "@/lib/content";
import { isPriced, startingPrice } from "@/lib/designer-pricing";
import { listAllDesignerProducts } from "@/lib/portal/designer-catalog-db";
import { getDesignerProductColors } from "@/lib/portal/designer-product-colors";
import { getDesignerPricing } from "@/lib/portal/designer-pricing";
import { getDesignerThumbnailImages, thumbnailKeysFor } from "@/lib/portal/designer-products";

export const dynamic = "force-dynamic";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export async function generateMetadata(): Promise<Metadata> {
  const content = await getSiteContent();
  return {
    title: `Design Your Own | ${content.brandName}`,
    description:
      "Browse every blank we can print on and design your own: pick an item, add text, art and your own images, and see your price instantly.",
    alternates: { canonical: "/product_design_tool" },
  };
}

export default async function ProductDesignToolCatalogPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const { type } = await searchParams;
  const [content, products, pricing, colorOverrides] = await Promise.all([
    getSiteContent(),
    listAllDesignerProducts(),
    getDesignerPricing(),
    getDesignerProductColors(),
  ]);

  // Items that can be ordered come first, then the ones still coming.
  const sorted = [...products].sort(
    (a, b) =>
      Number(isPriced(pricing, b)) - Number(isPriced(pricing, a)) ||
      a.category.localeCompare(b.category) ||
      a.name.localeCompare(b.name),
  );
  const thumbnailKeys = thumbnailKeysFor(sorted, colorOverrides);

  // Just one thumbnail per product -- the full per-product image/print-area
  // set only loads once a shopper actually opens that product's designer.
  const thumbnailImages = await getDesignerThumbnailImages(thumbnailKeys);
  const items: CatalogItem[] = sorted.map((p, i) => ({
    id: p.id,
    name: p.name,
    // For drinkware and the like, the sizes on offer say more than a style number does.
    meta: pricedBySize(p)
      ? p.sizes.join(" · ")
      : [p.brand, customerSku(p.itemNumber)].filter(Boolean).join(" · ") || (p.tags ?? [])[0] || p.category,
    category: p.category,
    photo: thumbnailImages[thumbnailKeys[i]] ?? p.sides[0].image,
    price: isPriced(pricing, p) ? `from ${money.format(startingPrice(pricing, p))}` : "Coming soon",
    swatches: (colorOverrides[p.id] ?? p.colors).slice(0, 6).map((c) => c.hex),
    tags: p.tags ?? [],
  }));

  return (
    <div id="top">
      <Nav
        brandName={content.brandName}
        logoUrl={content.logoUrl}
        productCategories={content.productCategories}
        shopUrl={content.shopUrl}
      />
      <main>
        <section className="gm-design-catalog">
          <div className="gm-container">
            <div className="gm-section-heading">
              <p className="gm-eyebrow">Design your own</p>
              <h1>Pick what you&rsquo;re decorating</h1>
              <p>Choose an item below to open it in the designer, add your art, and see your price instantly.</p>
              <p>
                <strong>Shipping is included on every order. No extra fees.</strong>
              </p>
            </div>
            <CatalogBrowser initialType={typeof type === "string" ? type : ""} items={items} />
          </div>
        </section>
      </main>
      <SiteFooter content={content} />
    </div>
  );
}
