import { PortalError } from "./http";

const BASE_URL = "https://api-m.paypal.com";

/** Live-mode client-credentials OAuth2 token -- fetched fresh per call rather than cached, since a serverless function's process doesn't live long enough for caching to pay off. */
async function paypalAccessToken(): Promise<string> {
  const clientId = process.env.PAYPAL_CLIENT_ID;
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new PortalError("PayPal isn't connected yet. Set PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET.", 500);
  }
  const auth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const res = await fetch(`${BASE_URL}/v1/oauth2/token`, {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new PortalError(`PayPal auth failed (${res.status}): ${body.slice(0, 300)}`, 502);
  }
  const data = (await res.json()) as { access_token: string };
  return data.access_token;
}

async function paypalFetch(path: string, init: RequestInit = {}) {
  const token = await paypalAccessToken();
  const res = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new PortalError(`PayPal API error ${res.status}: ${body.slice(0, 300)}`, 502);
  }
  return res;
}

/**
 * Creates a PayPal order priced from a flat total (the job's own line
 * items are already summed server-side, same as the Square plan would
 * have done) and returns its id plus the hosted "approve" link the
 * customer is redirected to -- PayPal's equivalent of a Stripe Checkout
 * Session URL. Capture happens later, server-side, once the webhook sees
 * the order was approved -- this call only creates it.
 */
export async function createPaypalOrder(input: {
  referenceId: string;
  amount: number;
  description: string;
  returnUrl: string;
  cancelUrl: string;
  /** Pre-fills the payer's email on PayPal's guest checkout page so it can skip straight to card entry instead of asking for it. */
  payerEmail?: string;
}): Promise<{ orderId: string; approveUrl: string }> {
  const res = await paypalFetch("/v2/checkout/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      intent: "CAPTURE",
      purchase_units: [
        {
          reference_id: input.referenceId,
          description: input.description.slice(0, 127),
          amount: { currency_code: "USD", value: input.amount.toFixed(2) },
        },
      ],
      payer: input.payerEmail ? { email_address: input.payerEmail } : undefined,
      payment_source: {
        paypal: {
          experience_context: {
            landing_page: "GUEST_CHECKOUT",
            user_action: "PAY_NOW",
            return_url: input.returnUrl,
            cancel_url: input.cancelUrl,
          },
        },
      },
    }),
  });
  const order = (await res.json()) as { id: string; links: { rel: string; href: string }[] };
  // With payment_source.paypal.experience_context set (as above), PayPal names this link
  // "payer-action" rather than the older "approve" -- accept either.
  const approve = order.links.find((l) => l.rel === "payer-action" || l.rel === "approve");
  if (!approve) throw new PortalError("PayPal didn't return an approval link. Try again.", 502);
  return { orderId: order.id, approveUrl: approve.href };
}

/** Captures an approved order's funds. Tolerates an order that's already been captured (e.g. a retried webhook) by treating it as the success it already is, rather than erroring. */
export async function capturePaypalOrder(orderId: string): Promise<{ status: string }> {
  const token = await paypalAccessToken();
  const res = await fetch(`${BASE_URL}/v2/checkout/orders/${orderId}/capture`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: "{}",
  });
  const body = await res.text();
  if (!res.ok) {
    if (res.status === 422 && body.includes("ORDER_ALREADY_CAPTURED")) return { status: "COMPLETED" };
    throw new PortalError(`PayPal capture failed (${res.status}): ${body.slice(0, 300)}`, 502);
  }
  return JSON.parse(body) as { status: string };
}

/** Verifies an incoming webhook by calling PayPal's own verification endpoint -- PayPal doesn't sign webhooks with a simple local HMAC the way Stripe/Square do. */
export async function verifyPaypalWebhook(headers: Headers, rawBody: string): Promise<boolean> {
  const webhookId = process.env.PAYPAL_WEBHOOK_ID;
  if (!webhookId) throw new PortalError("PAYPAL_WEBHOOK_ID isn't configured.", 500);
  const res = await paypalFetch("/v1/notifications/verify-webhook-signature", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      transmission_id: headers.get("paypal-transmission-id"),
      transmission_time: headers.get("paypal-transmission-time"),
      cert_url: headers.get("paypal-cert-url"),
      auth_algo: headers.get("paypal-auth-algo"),
      transmission_sig: headers.get("paypal-transmission-sig"),
      webhook_id: webhookId,
      webhook_event: JSON.parse(rawBody),
    }),
  });
  const data = (await res.json()) as { verification_status: string };
  return data.verification_status === "SUCCESS";
}
