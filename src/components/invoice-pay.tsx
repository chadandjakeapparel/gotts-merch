"use client";

import { useState } from "react";

/** The "Pay Now" control on a public invoice page -- always asks the server for a fresh (or still-pending) checkout link on click, rather than baking one in at page-load time, so the link works no matter how long the invoice has sat unopened. */
export function InvoicePay({ token }: { token: string }) {
  const [provider, setProvider] = useState<"paypal" | "stripe">("paypal");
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

  return (
    <div className="gm-invoice-pay">
      <select
        aria-label="Payment method"
        disabled={busy}
        onChange={(e) => setProvider(e.target.value as "paypal" | "stripe")}
        value={provider}
      >
        <option value="paypal">PayPal</option>
        <option value="stripe">Card (Stripe)</option>
      </select>
      <button className="gm-btn gm-btn--primary" disabled={busy} onClick={() => void pay()} type="button">
        {busy ? "Redirecting…" : "Pay Now"}
      </button>
      {error ? (
        <p className="gm-invoice-pay__error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
