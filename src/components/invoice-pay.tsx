"use client";

import { useState } from "react";

const HELCIM_SCRIPT_SRC = "https://secure.helcim.app/helcim-pay/services/start.js";

declare global {
  interface Window {
    appendHelcimPayIframe?: (checkoutToken: string, options?: { allowExit?: boolean }) => void;
  }
}

/** Loads the HelcimPay.js script at most once per page, however many times a customer clicks Pay Now. */
function loadHelcimScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.appendHelcimPayIframe) return resolve();
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${HELCIM_SCRIPT_SRC}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("Couldn't load the payment form. Try again.")));
      return;
    }
    const script = document.createElement("script");
    script.src = HELCIM_SCRIPT_SRC;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Couldn't load the payment form. Try again."));
    document.head.appendChild(script);
  });
}

/**
 * The "Pay Now" control on a public invoice page. PayPal and Stripe always
 * ask the server for a fresh checkout link on click (never reuse an older
 * pending one, so the link works no matter how long the invoice has sat
 * unopened) and redirect to it. Helcim is different -- HelcimPay.js renders
 * a payment modal right here on our own page instead of redirecting, so the
 * customer never leaves this invoice.
 */
export function InvoicePay({ token, enabledProviders }: { token: string; enabledProviders: ("helcim" | "paypal" | "stripe")[] }) {
  const [provider, setProvider] = useState<"helcim" | "paypal" | "stripe">(enabledProviders[0] || "helcim");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function payWithHelcim() {
    const res = await fetch(`/api/invoice/${token}/pay`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "helcim" }),
    });
    const data = (await res.json().catch(() => ({}))) as { checkoutToken?: string; error?: string };
    if (!res.ok || !data.checkoutToken) throw new Error(data.error || "Couldn't start checkout. Try again.");
    const checkoutToken = data.checkoutToken;

    await loadHelcimScript();

    const identifier = `helcim-pay-js-${checkoutToken}`;
    const onMessage = (event: MessageEvent) => {
      if (event.data?.eventName !== identifier) return;
      if (event.data.eventStatus === "SUCCESS") {
        void (async () => {
          try {
            const validateRes = await fetch(`/api/invoice/${token}/validate-helcim`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ checkoutToken, rawResponse: event.data.eventMessage }),
            });
            if (!validateRes.ok) throw new Error("We couldn't confirm that payment. Refresh and try again.");
            document.getElementById("helcimPayIframe")?.remove();
            window.location.reload();
          } catch (err) {
            setError(err instanceof Error ? err.message : "We couldn't confirm that payment. Refresh and try again.");
            setBusy(false);
          }
        })();
      } else if (event.data.eventStatus === "ABORTED") {
        setError("That card was declined. Try again or use a different card.");
        setBusy(false);
      } else if (event.data.eventStatus === "HIDE") {
        window.removeEventListener("message", onMessage);
        setBusy(false);
      }
    };
    window.addEventListener("message", onMessage);
    window.appendHelcimPayIframe?.(checkoutToken);
  }

  async function payWithRedirect() {
    const res = await fetch(`/api/invoice/${token}/pay`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider }),
    });
    const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
    if (!res.ok || !data.url) throw new Error(data.error || "Couldn't start checkout. Try again.");
    window.location.href = data.url;
  }

  async function pay() {
    setBusy(true);
    setError("");
    try {
      if (provider === "helcim") await payWithHelcim();
      else await payWithRedirect();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't start checkout. Try again.");
      setBusy(false);
    }
  }

  const labels: Record<"helcim" | "paypal" | "stripe", string> = { helcim: "Card", paypal: "PayPal", stripe: "Card (Stripe)" };

  return (
    <div className="gm-invoice-pay">
      {enabledProviders.length > 1 ? (
        <select
          aria-label="Payment method"
          disabled={busy}
          onChange={(e) => setProvider(e.target.value as "helcim" | "paypal" | "stripe")}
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
