"use client";

import Link from "next/link";
import { useState } from "react";
import { CATEGORIES, isApparel, PRODUCT_TYPES } from "@/lib/designer-catalog";

export interface CatalogItem {
  id: string;
  name: string;
  meta: string;
  photo: string;
  price: string;
  swatches: string[];
  tags: string[];
  category: string;
}

const slug = (type: string) => type.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

/** The product grid with its filter: apparel item types, then the other categories. The choice is kept in the address (?type=hats, ?type=drinkware) so it can be linked to. */
export function CatalogBrowser({ items, initialType }: { items: CatalogItem[]; initialType: string }) {
  // Only categories with something in them get a button.
  const others = CATEGORIES.filter((c) => !isApparel(c) && items.some((i) => i.category === c));
  const [type, setType] = useState(() => [...PRODUCT_TYPES, ...others].find((t) => slug(t) === initialType) ?? "");
  const [open, setOpen] = useState(true);
  const shown = !type ? items : items.filter((i) => (others.includes(type) ? i.category === type : i.tags.includes(type)));

  function choose(next: string) {
    setType(next);
    const url = new URL(window.location.href);
    if (next) url.searchParams.set("type", slug(next));
    else url.searchParams.delete("type");
    window.history.replaceState(null, "", url);
    // On a phone the menu sits above the grid, so fold it away to show the results.
    if (window.matchMedia("(max-width: 800px)").matches) setOpen(false);
  }

  return (
    <div className="gm-design-catalog__layout">
      <nav aria-label="Filter by item type" className="gm-design-filter">
        <button aria-expanded={open} className="gm-design-filter__head" onClick={() => setOpen((o) => !o)} type="button">
          <span>{others.length ? "Categories" : "Apparel"}</span>
          <span aria-hidden="true" className="gm-design-filter__chevron" />
        </button>
        {open ? (
          <ul>
            {["", ...others, ...PRODUCT_TYPES].map((t) => (
              <li key={t || "all"}>
                <button aria-pressed={type === t} onClick={() => choose(t)} type="button">
                  {t || "View All"}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </nav>

      <div>
        <p aria-live="polite" className="gm-design-catalog__count">
          {type ? `${type}: ` : ""}
          {shown.length} {shown.length === 1 ? "item" : "items"}
        </p>
        <div className="gm-design-catalog__grid">
          {shown.map((p) => (
            <Link className="gm-design-catalog__card" href={`/product_design_tool/${p.id}`} key={p.id} prefetch={false}>
              <span className="gm-design-catalog__photo">
                {/* eslint-disable-next-line @next/next/no-img-element -- catalog thumbnail, source varies (upload vs. static placeholder) */}
                <img alt={p.name} loading="lazy" src={p.photo} />
              </span>
              <span className="gm-design-catalog__body">
                <span className="gm-design-catalog__name">{p.name}</span>
                <span className="gm-design-catalog__meta">{p.meta}</span>
                <span className="gm-design-catalog__price">{p.price}</span>
                {p.swatches.length > 1 ? (
                  <span aria-hidden="true" className="gm-design-catalog__swatches">
                    {p.swatches.map((hex, i) => (
                      <span className="gm-design-catalog__swatch" key={i} style={{ background: hex }} />
                    ))}
                  </span>
                ) : null}
              </span>
            </Link>
          ))}
        </div>
        {shown.length === 0 ? <p className="gm-design-catalog__meta">Nothing here yet.</p> : null}
      </div>
    </div>
  );
}
