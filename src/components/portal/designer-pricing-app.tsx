"use client";

import { useState } from "react";
import { api } from "@/components/portal/api";
import { DECORATION_TYPES, pricedBySize, type Decoration, type Product } from "@/lib/designer-catalog";
import {
  DEFAULT_PRICING,
  DESIGNER_SIZES,
  OTHER_DECORATIONS,
  missingPrice,
  type PricingConfig,
  type QuantityBreak,
  type RushOption,
} from "@/lib/designer-pricing";

function timeAgo(iso: string | null): string {
  if (!iso) return "Never synced";
  const ms = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return "Synced just now";
  if (minutes < 60) return `Synced ${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `Synced ${hours}h ago`;
  return `Synced ${Math.round(hours / 24)}d ago`;
}

function NumberField({
  label, value, onChange, step = 0.01, min = 0,
}: { label: string; value: number; onChange: (n: number) => void; step?: number; min?: number }) {
  return (
    <label className="portal-field">
      {label}
      <input
        min={min}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
        step={step}
        type="number"
        value={value}
      />
    </label>
  );
}

/** One method's prices. Greyed out and locked unless the chosen item uses it. */
function MethodTable({ method, active, children }: { method: Decoration; active: boolean; children: React.ReactNode }) {
  return (
    <fieldset className="portal-method" data-method={method} disabled={!active}>
      <legend>
        {method} <span>{active ? "Used by this item" : "Not used by this item"}</span>
      </legend>
      {children}
    </fieldset>
  );
}

export function DesignerPricingApp({
  products,
  initial,
  initialLastSyncedAt,
}: {
  products: Product[];
  initial: PricingConfig;
  initialLastSyncedAt: string | null;
}) {
  const [config, setConfig] = useState<PricingConfig>(initial);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState("");
  const [lastSyncedAt, setLastSyncedAt] = useState(initialLastSyncedAt);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState("");
  const [search, setSearch] = useState("");
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  // Decoration methods changed here and not yet saved.
  const [changed, setChanged] = useState<Record<string, Decoration>>({});
  const [saved, setSaved] = useState<Record<string, Decoration>>({});

  const methodOf = (p: Product): Decoration => changed[p.id] ?? saved[p.id] ?? p.decoration ?? "Printed";
  const product = products.find((p) => p.id === productId) ?? products[0];
  const method = product ? methodOf(product) : "Printed";
  const missing = product ? missingPrice(config, { ...product, decoration: method }) : null;
  const bySize = product ? pricedBySize(product) : false;

  /** Sets or, when the box is emptied, clears one size's price for an item. */
  function setSizePrice(id: string, size: string, value: string) {
    setConfig((c) => {
      const prices = { ...c.sizePrices[id] };
      if (value === "") delete prices[size];
      else prices[size] = Number(value) || 0;
      return { ...c, sizePrices: { ...c.sizePrices, [id]: prices } };
    });
  }
  const words = search.trim().toLowerCase();
  const matches = products.filter((p) => !words || `${p.name} ${p.itemNumber ?? ""} ${methodOf(p)}`.toLowerCase().includes(words));

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    setSaveState("saving");
    setError("");
    try {
      const data = await api<{ pricing: PricingConfig }>("PATCH", "/api/portal/admin/designer-pricing", { pricing: config, decorations: changed });
      setConfig(data.pricing);
      setSaved((s) => ({ ...s, ...changed }));
      setChanged({});
      setSaveState("saved");
      window.setTimeout(() => setSaveState("idle"), 2500);
    } catch (err) {
      setSaveState("error");
      setError(err instanceof Error ? err.message : "Save failed.");
    }
  }

  async function syncNow() {
    setSyncing(true);
    setSyncError("");
    try {
      const data = await api<{ lastSyncedAt: string | null }>("POST", "/api/portal/admin/designer-pricing/sync");
      setLastSyncedAt(data.lastSyncedAt);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : "Sync failed.");
    } finally {
      setSyncing(false);
    }
  }

  return (
    <form className="portal-crm" onSubmit={handleSave}>
      <div className="portal-title-row">
        <div>
          <span className="portal-eyebrow">Staff</span>
          <h1>Designer pricing</h1>
        </div>
      </div>
      <p className="portal-hint">
        Pricing for the Custom Designer (gotts-custom-goods-studio). Saving here only updates the portal&apos;s own copy --
        a daily job pushes it into the designer automatically, or use &quot;Sync now&quot; below to push it right away.
      </p>
      <div className="portal-row">
        <button className="portal-btn small" disabled={syncing} onClick={syncNow} type="button">
          {syncing ? "Syncing…" : "Sync now"}
        </button>
        <p className="portal-muted small">{timeAgo(lastSyncedAt)}</p>
      </div>
      {syncError ? <p className="portal-msg err" role="alert">{syncError}</p> : null}
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}

      <section className="portal-panel">
        <div className="portal-panel-head"><h2>Item</h2></div>
        <div className="portal-panel-body">
          <div className="portal-row">
            <label className="portal-field">
              Search items
              <input
                onChange={(e) => {
                  setSearch(e.target.value);
                  const term = e.target.value.trim().toLowerCase();
                  const first = products.find((p) => `${p.name} ${p.itemNumber ?? ""} ${methodOf(p)}`.toLowerCase().includes(term));
                  if (term && first) setProductId(first.id);
                }}
                onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
                placeholder="Name, item number or method"
                type="search"
                value={search}
              />
            </label>
            <label className="portal-field">
              Item ({matches.length})
              <select onChange={(e) => setProductId(e.target.value)} value={product?.id ?? ""}>
                {product && !matches.some((p) => p.id === product.id) ? <option value={product.id}>{product.name}</option> : null}
                {matches.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {missingPrice(config, { ...p, decoration: methodOf(p) }) ? " (not priced)" : ""}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {product ? (
            <div className="portal-row">
              <label className="portal-field">
                Decoration method
                <select onChange={(e) => setChanged((c) => ({ ...c, [product.id]: e.target.value as Decoration }))} value={method}>
                  {DECORATION_TYPES.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </label>
              <NumberField
                label={bySize ? "Base price (sizes left blank)" : "Base price"}
                onChange={(n) => setConfig((c) => ({ ...c, basePrice: { ...c.basePrice, [product.id]: n } }))}
                value={config.basePrice[product.id] ?? 0}
              />
              <NumberField
                label="Delivery / piece"
                onChange={(n) => setConfig((c) => ({ ...c, deliveryPerUnit: { ...c.deliveryPerUnit, [product.id]: n } }))}
                value={config.deliveryPerUnit[product.id] ?? 0}
              />
            </div>
          ) : null}
          {product && bySize ? (
            <div className="portal-field" style={{ marginTop: 12 }}>
              <span>Price for each size, per piece before decoration</span>
              <div className="portal-row">
                {product.sizes.map((size) => (
                  <label className="portal-field" key={size}>
                    {size}
                    <input
                      min={0}
                      onChange={(e) => setSizePrice(product.id, size, e.target.value)}
                      placeholder={config.basePrice[product.id] ? String(config.basePrice[product.id]) : "0.00"}
                      step={0.01}
                      type="number"
                      value={config.sizePrices[product.id]?.[size] ?? ""}
                    />
                  </label>
                ))}
              </div>
            </div>
          ) : null}
          {missing ? (
            <p className="portal-msg err" role="status">
              Customers can&apos;t order this yet: enter {missing === "base" ? (bySize ? "a price for every size" : "a base price") : `a price for ${missing.toLowerCase()} decoration below`}.
            </p>
          ) : null}
        </div>
      </section>

      <section className="portal-panel">
        <div className="portal-panel-head"><h2>Decoration pricing</h2></div>
        <div className="portal-panel-body">
          <p className="portal-hint">Each table applies to every item using that method. Only the chosen item&apos;s method can be edited.</p>
          <MethodTable active={method === "Printed"} method="Printed">
            <div className="portal-row">
              <NumberField
                label="First color, per side"
                onChange={(n) => setConfig((c) => ({ ...c, printFirstColor: n }))}
                value={config.printFirstColor}
              />
              <NumberField
                label="Each extra color"
                onChange={(n) => setConfig((c) => ({ ...c, printExtraColor: n }))}
                value={config.printExtraColor}
              />
              <NumberField
                label="Max colors"
                min={1}
                onChange={(n) => setConfig((c) => ({ ...c, maxColors: Math.max(1, Math.round(n)) }))}
                step={1}
                value={config.maxColors}
              />
            </div>
          </MethodTable>
          {OTHER_DECORATIONS.map((d) => (
            <MethodTable active={method === d} key={d} method={d}>
              <div className="portal-row">
                <NumberField
                  label="Price per decorated side"
                  onChange={(n) => setConfig((c) => ({ ...c, decorationPrice: { ...c.decorationPrice, [d]: n } }))}
                  value={config.decorationPrice[d]}
                />
              </div>
            </MethodTable>
          ))}
        </div>
      </section>

      <section className="portal-panel">
        <div className="portal-panel-head">
          <h2>Size breakdown</h2>
        </div>
        <div className="portal-panel-body">
          <p className="portal-hint">Apparel only: the extra charge per piece for larger sizes, shared by every garment. Leave at 0 for no upcharge. Drinkware and other items are priced size by size under Item above.</p>
          <div className="portal-row">
            {DESIGNER_SIZES.map((size) => (
              <NumberField
                key={size}
                label={size}
                onChange={(n) => setConfig((c) => ({ ...c, sizeUpcharge: { ...c.sizeUpcharge, [size]: n } }))}
                value={config.sizeUpcharge[size] ?? 0}
              />
            ))}
          </div>
        </div>
      </section>

      <section className="portal-panel">
        <div className="portal-panel-head">
          <h2>Quantity breaks</h2>
          <button
            className="portal-btn small"
            onClick={() =>
              setConfig((c) => ({ ...c, quantityBreaks: [...c.quantityBreaks, { min: 1, discount: 0 }] }))
            }
            type="button"
          >
            Add quantity break
          </button>
        </div>
        <div className="portal-panel-body">
          <p className="portal-hint">Discount applied once an order reaches a given total piece count.</p>
          {config.quantityBreaks.map((b: QuantityBreak, i: number) => (
            <div className="portal-designer-product" key={i}>
              <div className="portal-designer-head">
                <p className="portal-eyebrow">Break {i + 1}</p>
                <button
                  className="portal-link small"
                  disabled={config.quantityBreaks.length <= 1}
                  onClick={() => setConfig((c) => ({ ...c, quantityBreaks: c.quantityBreaks.filter((_, j) => j !== i) }))}
                  type="button"
                >
                  Remove
                </button>
              </div>
              <div className="portal-row">
                <NumberField
                  label="Minimum pieces"
                  min={1}
                  onChange={(n) =>
                    setConfig((c) => ({
                      ...c,
                      quantityBreaks: c.quantityBreaks.map((x, j) => (j === i ? { ...x, min: Math.max(1, Math.round(n)) } : x)),
                    }))
                  }
                  step={1}
                  value={b.min}
                />
                <NumberField
                  label="Discount (0–1)"
                  onChange={(n) =>
                    setConfig((c) => ({
                      ...c,
                      quantityBreaks: c.quantityBreaks.map((x, j) => (j === i ? { ...x, discount: n } : x)),
                    }))
                  }
                  value={b.discount}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="portal-panel">
        <div className="portal-panel-head">
          <h2>Delivery timeline</h2>
          <button
            className="portal-btn small"
            onClick={() =>
              setConfig((c) => ({
                ...c,
                rushOptions: [...c.rushOptions, { id: `option-${Date.now()}`, label: "New option", days: "7 business days", surcharge: 0 }],
              }))
            }
            type="button"
          >
            Add delivery option
          </button>
        </div>
        <div className="portal-panel-body">
          <p className="portal-hint">Rush options customers can choose, with a surcharge as a fraction of the order (0–1).</p>
          {config.rushOptions.map((r: RushOption, i: number) => (
            <div className="portal-designer-product" key={r.id}>
              <div className="portal-designer-head">
                <p className="portal-eyebrow">{r.id}</p>
                <button
                  className="portal-link small"
                  disabled={config.rushOptions.length <= 1}
                  onClick={() => setConfig((c) => ({ ...c, rushOptions: c.rushOptions.filter((_, j) => j !== i) }))}
                  type="button"
                >
                  Remove
                </button>
              </div>
              <div className="portal-row">
                <label className="portal-field">
                  Label
                  <input
                    onChange={(e) =>
                      setConfig((c) => ({
                        ...c,
                        rushOptions: c.rushOptions.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)),
                      }))
                    }
                    value={r.label}
                  />
                </label>
                <label className="portal-field">
                  Turnaround
                  <input
                    onChange={(e) =>
                      setConfig((c) => ({
                        ...c,
                        rushOptions: c.rushOptions.map((x, j) => (j === i ? { ...x, days: e.target.value } : x)),
                      }))
                    }
                    placeholder="10 business days"
                    value={r.days}
                  />
                </label>
                <NumberField
                  label="Surcharge"
                  onChange={(n) =>
                    setConfig((c) => ({
                      ...c,
                      rushOptions: c.rushOptions.map((x, j) => (j === i ? { ...x, surcharge: n } : x)),
                    }))
                  }
                  value={r.surcharge}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="portal-row">
        <button className="portal-btn primary" disabled={saveState === "saving"} type="submit">
          {saveState === "saving" ? "Saving…" : "Save"}
        </button>
        <button
          className="portal-link small"
          onClick={() => setConfig(DEFAULT_PRICING)}
          type="button"
        >
          Reset to defaults
        </button>
        {saveState === "saved" ? <p className="portal-msg ok">Saved ✓</p> : null}
      </div>
    </form>
  );
}
