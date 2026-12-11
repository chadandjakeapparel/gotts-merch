import type { Metadata } from "next";
import Link from "next/link";
import { getSiteContent } from "@/lib/content";

export const dynamic = "force-dynamic";

type SearchParams = Promise<{ status?: string }>;

export async function generateMetadata(): Promise<Metadata> {
  const content = await getSiteContent();
  return {
    title: `Payment | ${content.brandName}`,
    robots: { index: false, follow: false },
  };
}

export default async function PayThanksPage({ searchParams }: { searchParams: SearchParams }) {
  const content = await getSiteContent();
  const success = (await searchParams).status !== "cancelled";

  return (
    <section className="gm-doc-page">
      <div className="gm-container">
        <div className="gm-section-heading">
          <p className="gm-eyebrow">{success ? "Payment received" : "Payment not completed"}</p>
          <h1>{success ? "Thank you!" : "Checkout was cancelled"}</h1>
        </div>

        <div className="gm-doc__body">
          {success ? (
            <p>
              We&apos;ve received your payment. A member of the {content.brandName} team will follow up if anything
              else is needed — no further action is required from you right now.
            </p>
          ) : (
            <p>
              Your checkout was cancelled and you have not been charged. If this was a mistake, reach out and we can
              send a new payment link.
            </p>
          )}
        </div>

        <div className="gm-blog-cta">
          <p>Questions about your order?</p>
          <Link className="gm-btn gm-btn--primary" href="/#quote">
            Get in Touch
          </Link>
        </div>
      </div>
    </section>
  );
}
