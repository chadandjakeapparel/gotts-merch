import type { Metadata } from "next";
import Link from "next/link";
import { customerSku } from "@/lib/designer-catalog";
import { Nav } from "@/components/nav";
import { SiteFooter } from "@/components/site-footer";
import { getSiteContent } from "@/lib/content";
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

export default async function ProductDesignToolCatalogPage() {
  const [content, products, pricing, colorOverrides] = await Promise.all([
    getSiteContent(),
    listAllDesignerProducts(),
    getDesignerPricing(),
    getDesignerProductColors(),
  ]);

  const sorted = [...products].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  const thumbnailKeys = thumbnailKeysFor(sorted, colorOverrides);

  // Just one thumbnail per product -- the full per-product image/print-area
  // set only loads once a shopper actually opens that product's designer.
  const thumbnailImages = await getDesignerThumbnailImages(thumbnailKeys);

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
            </div>
            <div className="gm-design-catalog__grid">
              {sorted.map((p, i) => {
                const colors = colorOverrides[p.id] ?? p.colors;
                const photo = thumbnailImages[thumbnailKeys[i]] ?? p.sides[0].image;
                return (
                  <Link className="gm-design-catalog__card" href={`/product_design_tool/${p.id}`} key={p.id}>
                    <span className="gm-design-catalog__photo">
                      {/* eslint-disable-next-line @next/next/no-img-element -- catalog thumbnail, source varies (upload vs. static placeholder) */}
                      <img alt={p.name} src={photo} />
                    </span>
                    <span className="gm-design-catalog__body">
                      <span className="gm-design-catalog__name">{p.name}</span>
                      <span className="gm-design-catalog__meta">
                        {[p.brand, customerSku(p.itemNumber)].filter(Boolean).join(" · ") || p.category}
                      </span>
                      <span className="gm-design-catalog__price">from {money.format(pricing.basePrice[p.id] ?? 0)}</span>
                      {colors.length > 1 ? (
                        <span className="gm-design-catalog__swatches" aria-hidden="true">
                          {colors.slice(0, 6).map((c) => (
                            <span key={c.id} className="gm-design-catalog__swatch" style={{ background: c.hex }} />
                          ))}
                        </span>
                      ) : null}
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        </section>
      </main>
      <SiteFooter content={content} />
    </div>
  );
}
