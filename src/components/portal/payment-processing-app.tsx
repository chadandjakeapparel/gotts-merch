"use client";

import { useState } from "react";
import type { PaymentProcessorSettings } from "@/lib/portal/payment-settings";
import { api } from "@/components/portal/api";

const PROCESSORS: { key: keyof PaymentProcessorSettings; label: string; hint: string }[] = [
  { key: "helcim", label: "Helcim", hint: "Card modal right on the invoice page -- customer never leaves it." },
  { key: "paypal", label: "PayPal", hint: "A hosted PayPal invoice -- PayPal's own branded page." },
  { key: "stripe", label: "Stripe", hint: "A hosted Stripe Checkout page." },
];

export function PaymentProcessingApp({ initial }: { initial: PaymentProcessorSettings }) {
  const [settings, setSettings] = useState(initial);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState("");

  const enabledCount = Object.values(settings).filter(Boolean).length;

  function toggle(key: keyof PaymentProcessorSettings) {
    setSettings((current) => ({ ...current, [key]: !current[key] }));
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    if (enabledCount === 0) {
      setError("Check at least one processor -- customers need at least one way to pay.");
      return;
    }
    setSaveState("saving");
    setError("");
    try {
      await api("PATCH", "/api/portal/admin/payment-processors", settings);
      setSaveState("saved");
      window.setTimeout(() => setSaveState("idle"), 2500);
    } catch (err) {
      setSaveState("error");
      setError(err instanceof Error ? err.message : "Save failed.");
    }
  }

  return (
    <form className="portal-crm" onSubmit={handleSave}>
      <div className="portal-title-row">
        <div>
          <span className="portal-eyebrow">Staff</span>
          <h1>Credit card processing</h1>
        </div>
      </div>
      <p className="portal-hint">
        Check which processor(s) customers can pay with -- on the Job Board, the invoice link, and anywhere else
        payment is requested. Checking just one removes the choice entirely and takes the customer straight to that
        processor.
      </p>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}

      <section className="portal-panel">
        <div className="portal-panel-head"><h2>Processors</h2></div>
        <div className="portal-panel-body">
          {PROCESSORS.map((p) => (
            <label className="portal-check" key={p.key}>
              <input checked={settings[p.key]} onChange={() => toggle(p.key)} type="checkbox" />
              <strong>{p.label}</strong>
              <span className="portal-muted small"> -- {p.hint}</span>
            </label>
          ))}
        </div>
      </section>

      <div className="portal-row-actions">
        <button className="portal-btn primary" disabled={saveState === "saving"} type="submit">
          {saveState === "saving" ? "Saving…" : "Save"}
        </button>
        {saveState === "saved" ? <span className="portal-msg ok">Saved.</span> : null}
      </div>
    </form>
  );
}
