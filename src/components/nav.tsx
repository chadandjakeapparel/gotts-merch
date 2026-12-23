"use client";

import { ShoppingCart } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDownIcon } from "@/components/icons";
import { BrandMark } from "@/components/logo";
import { useCart } from "@/components/designer/cart-store";
import type { ProductCategory } from "@/content/site-content";

const navLinks = [
  { href: "/#merch-activations", label: "On-Site Activations" },
  { href: "/#why-us", label: "Why Us" },
  { href: "/#about", label: "About Us" },
  { href: "/#process", label: "How It Works" },
  { href: "/blog", label: "Blog" },
];

export function Nav({
  brandName,
  logoUrl,
  productCategories,
  shopUrl,
}: {
  brandName: string;
  logoUrl: string;
  productCategories: ProductCategory[];
  shopUrl: string;
}) {
  const cart = useCart();
  const [open, setOpen] = useState(false);
  const [productsOpen, setProductsOpen] = useState(false);
  const [mobileProductsOpen, setMobileProductsOpen] = useState(false);
  const megaRef = useRef<HTMLDivElement>(null);
  const closeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function clearCloseTimeout() {
    if (closeTimeoutRef.current) {
      clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
  }

  function openProducts() {
    clearCloseTimeout();
    setProductsOpen(true);
  }

  // A short grace period before closing — without it, moving the mouse from
  // the trigger down into the panel (crossing the gap between them, which
  // isn't part of this element) reads as the pointer leaving and closes the
  // menu before it ever reaches the panel.
  function scheduleCloseProducts() {
    clearCloseTimeout();
    closeTimeoutRef.current = setTimeout(() => setProductsOpen(false), 250);
  }

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      if (megaRef.current && !megaRef.current.contains(event.target as Node)) {
        clearCloseTimeout();
        setProductsOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        clearCloseTimeout();
        setProductsOpen(false);
      }
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      clearCloseTimeout();
    };
  }, []);

  return (
    <header className="gm-nav">
      <div className="gm-nav__inner">
        <Link className="gm-nav__brand" href="/#top">
          <BrandMark brandName={brandName} logoSize={30} logoUrl={logoUrl} wordmarkSize={17} />
        </Link>
        <nav aria-label="Main navigation" className="gm-nav__links">
          <div
            className="gm-mega"
            onBlur={(event) => {
              if (!megaRef.current?.contains(event.relatedTarget as Node)) {
                clearCloseTimeout();
                setProductsOpen(false);
              }
            }}
            onMouseEnter={clearCloseTimeout}
            onMouseLeave={scheduleCloseProducts}
            ref={megaRef}
          >
            <button
              aria-expanded={productsOpen}
              className="gm-mega__trigger"
              onClick={openProducts}
              onMouseEnter={openProducts}
              type="button"
            >
              Products
              <ChevronDownIcon className="gm-mega__chevron" />
            </button>
            {productsOpen ? (
              <div className="gm-mega__panel">
                <Link
                  className="gm-mega__featured"
                  href="/brands"
                  onClick={() => setProductsOpen(false)}
                >
                  <span className="gm-mega__featured-eyebrow">Featured</span>
                  <span className="gm-mega__featured-title">Brands</span>
                  <span className="gm-mega__featured-desc">
                    Every manufacturer brand we print and sew for, in one place.
                  </span>
                </Link>
                <div className="gm-mega__grid">
                  {productCategories.map((category) => (
                    <Link
                      className="gm-mega__item"
                      href={`/products/${category.key}`}
                      key={category.key}
                      onClick={() => setProductsOpen(false)}
                    >
                      <span className="gm-mega__item-title">{category.title}</span>
                      <span className="gm-mega__item-desc">{category.description}</span>
                    </Link>
                  ))}
                  <Link
                    className="gm-mega__item"
                    href="/charity-golf-tournaments"
                    onClick={() => setProductsOpen(false)}
                  >
                    <span className="gm-mega__item-title">Charity Golf Tournaments</span>
                    <span className="gm-mega__item-desc">
                      Golf balls, apparel, gift bags & towels for your event.
                    </span>
                  </Link>
                  <Link
                    className="gm-mega__item"
                    href="/aviation"
                    onClick={() => setProductsOpen(false)}
                  >
                    <span className="gm-mega__item-title">Aviation</span>
                    <span className="gm-mega__item-desc">
                      Charter crew apparel, VIP gifting & hi-vis ground crew wear.
                    </span>
                  </Link>
                </div>
              </div>
            ) : null}
          </div>
          {navLinks.map((link) => (
            <Link href={link.href} key={link.href}>
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="gm-nav__actions">
          <Link className="gm-btn gm-btn--primary gm-nav__cta" href="/#quote">
            Get a Quote
          </Link>
          <Link className="gm-btn gm-btn--primary gm-nav__cta" href="/product_design_tool">
            Design Now
          </Link>
          <a
            className="gm-btn gm-btn--primary gm-nav__cta"
            href={shopUrl}
            rel="noreferrer"
            target="_blank"
          >
            Shop Now
          </a>
        </div>
        <Link aria-label={`Cart${cart.length > 0 ? ` (${cart.length} items)` : ""}`} className="gm-nav__cart" href="/cart">
          <ShoppingCart aria-hidden="true" className="gm-nav__cart-icon" />
          {cart.length > 0 ? <span className="gm-nav__cart-badge">{cart.length}</span> : null}
        </Link>
        <button
          aria-expanded={open}
          aria-label={open ? "Close menu" : "Open menu"}
          className="gm-nav__toggle"
          onClick={() => setOpen((current) => !current)}
          type="button"
        >
          <span />
          <span />
        </button>
      </div>
      {open ? (
        <nav aria-label="Mobile navigation" className="gm-nav__mobile">
          <div className="gm-nav__mobile-group">
            <button
              aria-expanded={mobileProductsOpen}
              className="gm-nav__mobile-trigger"
              onClick={() => setMobileProductsOpen((current) => !current)}
              type="button"
            >
              Products
              <ChevronDownIcon className="gm-mega__chevron" />
            </button>
            {mobileProductsOpen ? (
              <div className="gm-nav__mobile-submenu">
                <Link href="/brands" onClick={() => setOpen(false)}>
                  Brands
                </Link>
                {productCategories.map((category) => (
                  <Link
                    href={`/products/${category.key}`}
                    key={category.key}
                    onClick={() => setOpen(false)}
                  >
                    {category.title}
                  </Link>
                ))}
                <Link href="/charity-golf-tournaments" onClick={() => setOpen(false)}>
                  Charity Golf Tournaments
                </Link>
                <Link href="/aviation" onClick={() => setOpen(false)}>
                  Aviation
                </Link>
              </div>
            ) : null}
          </div>
          {navLinks.map((link) => (
            <Link href={link.href} key={link.href} onClick={() => setOpen(false)}>
              {link.label}
            </Link>
          ))}
          <Link href="/#quote" onClick={() => setOpen(false)}>
            Get a Quote
          </Link>
          <Link href="/product_design_tool" onClick={() => setOpen(false)}>
            Design Now
          </Link>
          <a href={shopUrl} onClick={() => setOpen(false)} rel="noreferrer" target="_blank">
            Shop Now
          </a>
        </nav>
      ) : null}
    </header>
  );
}
