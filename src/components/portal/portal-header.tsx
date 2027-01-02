"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Viewer } from "@/lib/portal/types";

export type PortalNavKey =
  | "inventory"
  | "my-jobs"
  | "my-designs"
  | "admin"
  | "roles"
  | "audit-log"
  | "payment-processing"
  | "sales-tax"
  | "crm"
  | "jobs"
  | "invoices"
  | "kpis"
  | "customers"
  | "vendors"
  | "bills"
  | "tasks"
  | "files"
  | "estimates"
  | "ai-usage"
  | "designer-pricing"
  | "designer-products"
  | "saved-designs"
  | "quote"
  | "business-info"
  | "items"
  | "job-postings"
  | "blog"
  | "purchase-orders"
  | "accounts-payable"
  | "return-authorizations"
  | "email-settings"
  | "account";

type NavItem = [PortalNavKey, string, string];

function NavDropdown({
  label,
  items,
  current,
  active,
  onNavigate,
}: {
  label: string;
  items: NavItem[];
  current: PortalNavKey;
  active: boolean;
  /** Also called (alongside closing this dropdown's own menu) when a menu link is picked -- lets the mobile nav panel close itself too. */
  onNavigate?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (!items.length) return null;

  return (
    <div className="portal-nav-dropdown" ref={ref}>
      <button
        aria-expanded={open}
        className={`portal-nav-dropdown__trigger${active ? " active" : ""}`}
        onClick={() => setOpen((o) => !o)}
        type="button"
      >
        {label}
        <span aria-hidden="true" className="portal-nav-dropdown__caret">▾</span>
      </button>
      {open ? (
        <div className="portal-nav-dropdown__menu" role="menu">
          {items.map(([key, href, text]) => (
            <Link
              aria-current={current === key ? "page" : undefined}
              href={href}
              key={key}
              onClick={() => {
                setOpen(false);
                onNavigate?.();
              }}
              role="menuitem"
            >
              {text}
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function PortalHeader({
  viewer,
  current,
  children,
}: {
  viewer: Viewer;
  current: PortalNavKey;
  children?: React.ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!mobileOpen) return;
    function onPointerDown(event: MouseEvent) {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) setMobileOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMobileOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileOpen]);

  async function signOut() {
    await fetch("/api/portal/logout", { method: "POST" }).catch(() => {});
    window.location.assign("/portal/login");
  }

  // Staff land on CRM when they open the portal fresh (bare /portal), so the
  // Inventory nav link needs its own marker to still reach inventory.
  const inventoryHref = viewer.role === "staff" ? "/portal?view=inventory" : "/portal";

  // A staff login only sees a link if their role can use that area; "admin"
  // and "roles" (login/permission management) show for the Admin role only,
  // whatever Roles & Permissions says, since granting those would let a
  // restricted login just grant itself everything else. Vendors, Bills,
  // Accounts Payable, and Return Authorizations don't have their own area --
  // they ride on "purchase-orders", same as those APIs.
  const canSee = (key: PortalNavKey) =>
    key === "admin" || key === "roles" || key === "audit-log" || key === "payment-processing" || key === "sales-tax"
      ? viewer.isAdmin
      : key === "account"
        ? true
        : key === "vendors" || key === "bills" || key === "accounts-payable" || key === "return-authorizations"
          ? (viewer.permissions["purchase-orders"] ?? true)
        : key === "ai-usage"
          ? (viewer.permissions["saved-designs"] ?? true)
          : (viewer.permissions[key as keyof typeof viewer.permissions] ?? true);

  const mainNavItems: NavItem[] = (
    [
      ["crm", "/portal/crm", "CRM"],
      ["jobs", "/portal/jobs", "Job Board"],
      ["kpis", "/portal/kpis", "KPIs"],
      ["tasks", "/portal/tasks", "Tasks"],
      ["files", "/portal/files", "Files"],
      ["items", "/portal/items", "Items"],
    ] as NavItem[]
  ).filter(([key]) => canSee(key));

  const financeItems: NavItem[] = (
    [
      ["invoices", "/portal/invoices", "Invoices"],
      ["purchase-orders", "/portal/purchase-orders", "Purchase Orders"],
      ["bills", "/portal/bills", "Bills"],
      ["accounts-payable", "/portal/accounts-payable", "Accounts Payable"],
      ["return-authorizations", "/portal/return-authorizations", "Return Authorizations"],
      ["sales-tax", "/portal/admin/sales-tax", "Sales Tax"],
    ] as NavItem[]
  ).filter(([key]) => canSee(key));
  const financeActive = financeItems.some(([key]) => key === current);

  const listsItems: NavItem[] = (
    [
      ["customers", "/portal/customers", "Customers"],
      ["vendors", "/portal/vendors", "Vendors"],
    ] as NavItem[]
  ).filter(([key]) => canSee(key));
  const listsActive = listsItems.some(([key]) => key === current);

  // Alphabetical, per how this menu was asked to be laid out.
  const adminMenuItems: NavItem[] = (
    [
      ["ai-usage", "/portal/admin/ai-usage", "AI Logo Usage"],
      ["audit-log", "/portal/admin/audit-log", "Audit Log"],
      ["blog", "/portal/admin/blog", "Blog"],
      ["business-info", "/portal/admin/business-info", "Business Information"],
      ["admin", "/portal/admin", "Client Logins"],
      ["payment-processing", "/portal/admin/payment-processing", "Credit Card Processing"],
      ["designer-pricing", "/portal/admin/designer-pricing", "Designer Pricing"],
      ["designer-products", "/portal/admin/designer-products", "Designer Products"],
      ["email-settings", "/portal/admin/email-settings", "Email Settings"],
      ["quote", "/portal/quote", "Get a Quote"],
      ["inventory", inventoryHref, "Inventory"],
      ["job-postings", "/portal/admin/job-postings", "Job Postings"],
      ["account", "/portal/account", "My Account"],
      ["roles", "/portal/admin/roles", "Roles & Permissions"],
      ["saved-designs", "/portal/admin/saved-designs", "Saved Designs"],
    ] as NavItem[]
  ).filter(([key]) => canSee(key));
  const adminMenuActive = adminMenuItems.some(([key]) => key === current);

  const closeMobile = () => setMobileOpen(false);

  return (
    <header className="portal-top">
      <div className="portal-top-inner">
        <Link className="portal-brand" href="/portal" onClick={closeMobile}>
          <span className="portal-mark">{viewer.role === "staff" ? "Admin portal" : "Client portal"}</span>
        </Link>
        <button
          aria-controls="portal-nav-panel"
          aria-expanded={mobileOpen}
          aria-label={mobileOpen ? "Close menu" : "Open menu"}
          className="portal-mobile-toggle"
          onClick={() => setMobileOpen((o) => !o)}
          type="button"
        >
          <span aria-hidden="true">{mobileOpen ? "✕" : "☰"}</span>
        </button>
        <div className={`portal-nav-panel${mobileOpen ? " open" : ""}`} id="portal-nav-panel" ref={panelRef}>
          <nav aria-label="Portal" className="portal-nav">
            {viewer.role === "staff" ? (
              <>
                {mainNavItems.map(([key, href, text]) => (
                  <Link aria-current={current === key ? "page" : undefined} href={href} key={key} onClick={closeMobile}>{text}</Link>
                ))}
                <NavDropdown active={financeActive} current={current} items={financeItems} label="Finance" onNavigate={closeMobile} />
                <NavDropdown active={listsActive} current={current} items={listsItems} label="Lists" onNavigate={closeMobile} />
                <NavDropdown active={adminMenuActive} current={current} items={adminMenuItems} label="Administrative Tasks" onNavigate={closeMobile} />
              </>
            ) : (
              <>
                <Link aria-current={current === "inventory" ? "page" : undefined} href={inventoryHref} onClick={closeMobile}>Inventory</Link>
                <Link aria-current={current === "my-jobs" ? "page" : undefined} href="/portal/my-jobs" onClick={closeMobile}>My Jobs</Link>
                <Link aria-current={current === "estimates" ? "page" : undefined} href="/portal/estimates" onClick={closeMobile}>Estimates</Link>
                <Link aria-current={current === "my-designs" ? "page" : undefined} href="/portal/my-designs" onClick={closeMobile}>My Designs</Link>
                <Link aria-current={current === "account" ? "page" : undefined} href="/portal/account" onClick={closeMobile}>My account</Link>
              </>
            )}
          </nav>
          <div className="portal-top-actions">
            {children}
            <span className="portal-who" title={viewer.email}>{viewer.name || viewer.email}</span>
            <button className="portal-btn ghost small" onClick={signOut} type="button">Sign out</button>
          </div>
        </div>
      </div>
    </header>
  );
}
