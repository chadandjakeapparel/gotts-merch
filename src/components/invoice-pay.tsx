"use client";

import { useState } from "react";

/** The "Pay Now" control on a public invoice page -- always asks the server for a fresh checkout link on click (never reuses an older pending one, so the link works no matter how long the invoice has sat unopened) and redirects to it. */
export function InvoicePay({ token, enabledProviders }: { token: string; enabledProviders: ("paypal" | "stripe")[] }) {
  const [provider, setProvider] = useState<"paypal" | "stripe">(enabledProviders[0] || "paypal");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function pay() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/invoice/${token}/pay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider }),
      });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) throw new Error(data.error || "Couldn't start checkout. Try again.");
      window.location.href = data.url;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't start checkout. Try again.");
      setBusy(false);
    }
  }

  const labels: Record<"paypal" | "stripe", string> = { paypal: "PayPal", stripe: "Card (Stripe)" };

  return (
    <div className="gm-invoice-pay">
      {enabledProviders.length > 1 ? (
        <select
          aria-label="Payment method"
          disabled={busy}
          onChange={(e) => setProvider(e.target.value as "paypal" | "stripe")}
          value={provider}
        >
          {enabledProviders.map((p) => (
            <option key={p} value={p}>{labels[p]}</option>
          ))}
        </select>
      ) : null}
      <button className="gm-btn gm-btn--primary" disabled={busy} onClick={() => void pay()} type="button">
        {busy ? "Loading…" : "Pay Now"}
      </button>
      {error ? (
        <p className="gm-invoice-pay__error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
