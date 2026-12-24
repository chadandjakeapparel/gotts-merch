"use client";

import { useState } from "react";
import { api } from "@/components/portal/api";
import type { Product } from "@/lib/designer-catalog";
import {
  DEFAULT_PRICING,
  DESIGNER_SIZES,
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

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    setSaveState("saving");
    setError("");
    try {
      const data = await api<{ pricing: PricingConfig }>("PATCH", "/api/portal/admin/designer-pricing", { pricing: config });
      setConfig(data.pricing);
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
        <div className="portal-panel-head"><h2>Product style</h2></div>
        <div className="portal-panel-body">
          {products.map((p) => (
            <div className="portal-designer-product" key={p.id}>
              <p className="portal-eyebrow">{p.name}</p>
              <div className="portal-row">
                <NumberField
                  label="Base price"
                  onChange={(n) => setConfig((c) => ({ ...c, basePrice: { ...c.basePrice, [p.id]: n } }))}
                  value={config.basePrice[p.id] ?? 0}
                />
                <NumberField
                  label="Delivery / piece"
                  onChange={(n) => setConfig((c) => ({ ...c, deliveryPerUnit: { ...c.deliveryPerUnit, [p.id]: n } }))}
                  value={config.deliveryPerUnit[p.id] ?? 0}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="portal-panel">
        <div className="portal-panel-head">
          <h2>Size breakdown</h2>
        </div>
        <div className="portal-panel-body">
          <p className="portal-hint">Extra charge added per piece for larger sizes. Leave at 0 for no upcharge.</p>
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
        <div className="portal-panel-head"><h2>Ink colors</h2></div>
        <div className="portal-panel-body">
          <p className="portal-hint">Printing charge per side, by how many ink colors are used.</p>
          <div className="portal-row">
            <NumberField
              label="First color"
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
