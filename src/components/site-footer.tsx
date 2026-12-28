import Link from "next/link";
import { ClientLoginLink } from "@/components/client-login-link";
import { FacebookIcon, LinkedInIcon, TwitterIcon } from "@/components/icons";
import { BrandMark } from "@/components/logo";
import type { SiteContent } from "@/content/site-content";
import { getBusinessInfo } from "@/lib/portal/business-info";

export async function SiteFooter({ content }: { content: SiteContent }) {
  const year = new Date().getFullYear();
  const { social } = await getBusinessInfo();
  const socialLinks = [
    social.linkedinUrl ? { label: "LinkedIn", url: social.linkedinUrl, Icon: LinkedInIcon } : null,
    social.facebookUrl ? { label: "Facebook", url: social.facebookUrl, Icon: FacebookIcon } : null,
    social.twitterUrl ? { label: "Twitter / X", url: social.twitterUrl, Icon: TwitterIcon } : null,
  ].filter((l): l is { label: string; url: string; Icon: typeof LinkedInIcon } => l !== null);

  return (
    <>
      <footer className="gm-footer">
        <div className="gm-container gm-footer__inner">
          <div className="gm-footer__brand">
            <div className="gm-footer__brand-mark">
              <BrandMark
                brandName={content.brandName}
                logoSize={30}
                logoUrl={content.logoUrl}
                wordmarkSize={15}
              />
            </div>
            <p className="gm-footer__tagline">{content.footerTagline}</p>
          </div>
          <nav aria-label="Footer navigation" className="gm-footer__nav">
            <Link href="/#products">Products</Link>
            <Link href="/charity-golf-tournaments">Charity Golf Tournaments</Link>
            <Link href="/aviation">Aviation</Link>
            <Link href="/brands">Brands</Link>
            <Link href="/#merch-activations">On-Site Activations</Link>
            <Link href="/#why-us">Why Us</Link>
            <Link href="/#about">About Us</Link>
            <Link href="/#process">How It Works</Link>
            <Link href="/#faq">FAQ</Link>
            <Link href="/#quote">Get a Quote</Link>
            <Link href="/blog">Blog</Link>
            <Link href="/jobs">Careers</Link>
            <Link href="/get-to-know-us">Get to Know Us</Link>
          </nav>
          {socialLinks.length ? (
            <div className="gm-footer__social">
              {socialLinks.map(({ label, url, Icon }) => (
                <a aria-label={label} href={url} key={label} rel="noreferrer noopener" target="_blank">
                  <Icon size={18} />
                </a>
              ))}
            </div>
          ) : null}
        </div>
        <div className="gm-container gm-footer__bottom">
          <p>
            © {year} {content.brandName}. All rights reserved.
          </p>
        </div>
      </footer>
      <ClientLoginLink />
    </>
  );
}
