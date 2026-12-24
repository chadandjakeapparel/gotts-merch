"use client";

import { Fragment, useState } from "react";
import type { Product } from "@/lib/designer-catalog";
import type { SavedDesignThread } from "@/lib/portal/designer-saved-designs";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

function fmtDateTime(value: string) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function productName(products: Product[], productId: string) {
  return products.find((p) => p.id === productId)?.name ?? productId;
}

function colorName(products: Product[], productId: string, colorId: string) {
  return products.find((p) => p.id === productId)?.colors.find((c) => c.id === colorId)?.name ?? colorId;
}

function quantityTotal(quantities: Record<string, number>) {
  return Object.values(quantities).reduce((sum, n) => sum + (Number(n) || 0), 0);
}

export function SavedDesignsApp({ threads, products }: { threads: SavedDesignThread[]; products: Product[] }) {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const q = query.trim().toLowerCase();
  const filtered = q
    ? threads.filter(
        (t) =>
          t.email.toLowerCase().includes(q) ||
          t.name.toLowerCase().includes(q) ||
          productName(products, t.latest.productId).toLowerCase().includes(q),
      )
    : threads;

  return (
    <div className="portal-crm">
      <div className="portal-title-row">
        <div>
          <span className="portal-eyebrow">Staff</span>
          <h1>Saved designs</h1>
          <p className="portal-hint">
            Every design a customer has saved from <code>/product_design_tool</code>, with every version they&apos;ve
            saved under that link -- so you can see if, and when, they came back to make changes. Open a link
            yourself to see the actual design the same way the customer does.
          </p>
        </div>
      </div>

      <div className="portal-toolbar">
        <input
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name, email or product"
          type="search"
          value={query}
        />
      </div>

      <div className="portal-table-wrap">
        <table className="portal-table">
          <thead>
            <tr>
              <th>Customer</th>
              <th>Product</th>
              <th>Versions</th>
              <th>First saved</th>
              <th>Last saved</th>
              <th>Price</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {filtered.length ? (
              filtered.map((t) => {
                const isOpen = !!expanded[t.token];
                return (
                  <Fragment key={t.token}>
                    <tr>
                      <td>
                        <div style={{ fontWeight: 600 }}>{t.name || t.email || "(no name)"}</div>
                        {t.name ? <div className="portal-muted small">{t.email}</div> : null}
                      </td>
                      <td>
                        {productName(products, t.latest.productId)}
                        <div className="portal-muted small">{colorName(products, t.latest.productId, t.latest.colorId)}</div>
                      </td>
                      <td>
                        {t.versions.length}
                        {t.versions.length > 1 ? (
                          <button
                            className="portal-link"
                            onClick={() => setExpanded((e) => ({ ...e, [t.token]: !isOpen }))}
                            style={{ display: "block" }}
                            type="button"
                          >
                            {isOpen ? "Hide history" : "View history"}
                          </button>
                        ) : null}
                      </td>
                      <td>{fmtDateTime(t.firstSavedAt)}</td>
                      <td>{fmtDateTime(t.lastSavedAt)}</td>
                      <td>{money.format(t.latest.priceCents / 100)}</td>
                      <td>
                        <a className="portal-link" href={`/design/${t.token}`} rel="noreferrer" target="_blank">
                          Open design
                        </a>
                      </td>
                    </tr>
                    {isOpen ? (
                      <tr>
                        <td colSpan={7}>
                          <table className="portal-table compact">
                            <thead>
                              <tr>
                                <th>Saved at</th>
                                <th>Product</th>
                                <th>Qty</th>
                                <th>Rush</th>
                                <th>Price</th>
                              </tr>
                            </thead>
                            <tbody>
                              {t.versions.map((v) => (
                                <tr key={v.id}>
                                  <td>{fmtDateTime(v.createdAt)}</td>
                                  <td>
                                    {productName(products, v.productId)} / {colorName(products, v.productId, v.colorId)}
                                  </td>
                                  <td>{quantityTotal(v.quantities)}</td>
                                  <td>{v.rushId || "—"}</td>
                                  <td>{money.format(v.priceCents / 100)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })
            ) : (
              <tr>
                <td className="portal-col-empty" colSpan={7}>
                  {threads.length ? "No saved designs match that search." : "No saved designs yet."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
