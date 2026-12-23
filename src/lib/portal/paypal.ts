import { PortalError } from "./http";

// Defaults to live -- unchanged from before this was made configurable.
// Set PAYPAL_ENV=sandbox (alongside sandbox PAYPAL_CLIENT_ID/SECRET) to
// test the self-checkout flow without moving real money; must match
// whatever NEXT_PUBLIC_PAYPAL_ENV the client-side Card Fields SDK loads.
const BASE_URL = process.env.PAYPAL_ENV === "sandbox" ? "https://api-m.sandbox.paypal.com" : "https://api-m.paypal.com";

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

async function fetchPaypalInvoiceViewUrl(invoiceId: string): Promise<string | undefined> {
  const res = await paypalFetch(`/v2/invoicing/invoices/${invoiceId}`, { headers: { accept: "application/json" } });
  const full = JSON.parse(await res.text()) as { detail?: { metadata?: { recipient_view_url?: string } } };
  return full.detail?.metadata?.recipient_view_url;
}

/** PayPal invoice numbers must be unique per merchant account -- this finds the one already under a given number, if any, so a retry (or a locally-deleted-but-not-cancelled-on-PayPal's-side payment row) can reuse it instead of erroring. */
async function findPaypalInvoiceByNumber(
  invoiceNumber: string,
): Promise<{ id: string; status: string; viewUrl?: string } | null> {
  const res = await paypalFetch("/v2/invoicing/search-invoices", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ invoice_number: invoiceNumber }),
  });
  const data = (await res.json()) as {
    items?: { id: string; status: string; detail?: { metadata?: { recipient_view_url?: string } } }[];
  };
  const match = data.items?.[0];
  if (!match) return null;
  return { id: match.id, status: match.status, viewUrl: match.detail?.metadata?.recipient_view_url };
}

/**
 * Finds a usable invoice number starting from `baseNumber` -- reuses an
 * existing pending invoice under it if there is one (a retry), or falls
 * through to "-2", "-3", etc. once that number's already settled by a paid
 * invoice, so a second payment request on the same job (e.g. the remaining
 * balance after its total changed) gets its own fresh number instead of
 * colliding with the first, already-paid one.
 */
async function resolveUsablePaypalInvoiceNumber(
  baseNumber: string,
): Promise<{ invoiceNumber: string; reuse?: { id: string; viewUrl: string } }> {
  for (let i = 0; i < 20; i++) {
    const candidate = i === 0 ? baseNumber : `${baseNumber}-${i + 1}`.slice(0, 25);
    const existing = await findPaypalInvoiceByNumber(candidate);
    if (!existing) return { invoiceNumber: candidate };
    if (existing.status === "PAID" || existing.status === "MARKED_AS_PAID") continue;
    if (existing.status !== "CANCELLED") {
      const viewUrl = existing.viewUrl || (await fetchPaypalInvoiceViewUrl(existing.id));
      if (viewUrl) return { invoiceNumber: candidate, reuse: { id: existing.id, viewUrl } };
    }
  }
  throw new PortalError("Couldn't find a free PayPal invoice number for this job. Check Finance.", 500);
}

/**
 * Creates and sends a PayPal Invoice -- PayPal's own hosted invoice page,
 * which has a much better UI than the plain Orders-API checkout redirect
 * this replaces. The invoice's recipient email is left unset and its own
 * notification suppressed (send_to_recipient: false) since we send the
 * single link ourselves via the portal/invoice page; PayPal still makes the
 * invoice payable without it. Per-item tax mirrors the job's own taxable
 * line items and rate, rather than one synthetic "Sales tax" line.
 *
 * invoiceNumber is the same number shown in Finance and on the Job Board
 * card, so PayPal's invoice always matches what staff see there. Since
 * PayPal requires that number to be unique per account, an existing
 * invoice under it (from an earlier request for this same job) is reused
 * rather than recreated.
 */
export async function createPaypalInvoice(input: {
  invoiceNumber: string;
  /** A free-text reference shown on the invoice (e.g. "Sales Order 1234") -- unlike invoice_number, PayPal doesn't require this to be unique. */
  reference: string;
  customerName: string;
  description: string;
  taxRatePercent: number;
  lineItems: { name: string; description: string; quantity: number; unitPrice: number; taxable: boolean }[];
}): Promise<{ invoiceId: string; viewUrl: string }> {
  const { invoiceNumber, reuse } = await resolveUsablePaypalInvoiceNumber(input.invoiceNumber);
  if (reuse) return { invoiceId: reuse.id, viewUrl: reuse.viewUrl };

  const createRes = await paypalFetch("/v2/invoicing/invoices", {
    method: "POST",
    // Without this, PayPal's minimal create response omits `id` entirely (only Checkout Orders' minimal response includes it).
    headers: { "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({
      detail: {
        invoice_number: invoiceNumber,
        reference: input.reference.slice(0, 120),
        currency_code: "USD",
        note: input.description.slice(0, 4000),
        payment_term: { term_type: "DUE_ON_RECEIPT" },
      },
      primary_recipients: [{ billing_info: { name: { full_name: input.customerName.slice(0, 300) } } }],
      items: input.lineItems.map((li) => ({
        name: (li.name || "Item").slice(0, 200),
        description: li.description.slice(0, 1000) || undefined,
        quantity: String(li.quantity),
        unit_amount: { currency_code: "USD", value: li.unitPrice.toFixed(2) },
        tax: li.taxable && input.taxRatePercent > 0 ? { percent: String(input.taxRatePercent) } : undefined,
      })),
    }),
  });
  const createBody = await createRes.text();
  const created = JSON.parse(createBody) as { id?: string; links?: { rel: string; href: string }[] };
  const id = created.id || created.links?.find((l) => /\/v2\/invoicing\/invoices\/[^/]+$/.test(l.href))?.href.split("/").pop();
  if (!id) throw new PortalError(`PayPal didn't return an invoice: ${createBody.slice(0, 300)}`, 502);

  await paypalFetch(`/v2/invoicing/invoices/${id}/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ send_to_recipient: false, send_to_invoicer: false }),
  });

  const viewUrl = await fetchPaypalInvoiceViewUrl(id);
  if (!viewUrl) throw new PortalError("PayPal didn't return an invoice link. Try again.", 502);
  return { invoiceId: id, viewUrl };
}

/**
 * Creates a PayPal Order (Orders API, not Invoicing) for the self-checkout
 * cart -- unlike createPaypalInvoice, this is what Card Fields' client-side
 * `createOrder` callback needs: an order id it can submit a tokenized card
 * payment against, with no PayPal-hosted page or redirect involved.
 */
export async function createPaypalOrder(input: {
  amount: number;
  description: string;
  invoiceId?: string;
  shipping?: {
    name: string;
    line1: string;
    line2: string;
    city: string;
    state: string;
    zip: string;
    country: string;
  };
}): Promise<{ orderId: string }> {
  const res = await paypalFetch("/v2/checkout/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({
      intent: "CAPTURE",
      purchase_units: [
        {
          amount: { currency_code: "USD", value: input.amount.toFixed(2) },
          description: input.description.slice(0, 127),
          invoice_id: input.invoiceId?.slice(0, 127),
          shipping: input.shipping
            ? {
                name: { full_name: input.shipping.name.slice(0, 300) || "Customer" },
                address: {
                  address_line_1: input.shipping.line1.slice(0, 300),
                  address_line_2: input.shipping.line2.slice(0, 300) || undefined,
                  admin_area_2: input.shipping.city.slice(0, 120),
                  admin_area_1: input.shipping.state.slice(0, 120),
                  postal_code: input.shipping.zip.slice(0, 60),
                  country_code: (input.shipping.country || "US").slice(0, 2).toUpperCase(),
                },
              }
            : undefined,
        },
      ],
    }),
  });
  const data = (await res.json()) as { id?: string };
  if (!data.id) throw new PortalError("PayPal didn't return an order. Try again.", 502);
  return { orderId: data.id };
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
