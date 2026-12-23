import type { Metadata } from "next";
import { Nav } from "@/components/nav";
import { SiteFooter } from "@/components/site-footer";
import { CartApp } from "@/components/designer/CartApp";
import { getSiteContent } from "@/lib/content";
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
  const [content, productImages] = await Promise.all([getSiteContent(), getDesignerProductImages()]);

  return (
    <div id="top">
      <Nav
        brandName={content.brandName}
        logoUrl={content.logoUrl}
        productCategories={content.productCategories}
        shopUrl={content.shopUrl}
      />
      <CartApp productImages={productImages} />
      <SiteFooter content={content} />
    </div>
  );
}
