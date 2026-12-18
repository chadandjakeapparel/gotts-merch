import { createHash, createHmac } from "node:crypto";
import { PortalError } from "./http";

const BASE_URL = "https://api.helcim.com/v2";

function apiToken(): string {
  const token = process.env.HELCIM_API_TOKEN;
  if (!token) throw new PortalError("Helcim isn't connected yet. Set HELCIM_API_TOKEN.", 500);
  return token;
}

/**
 * Starts a HelcimPay.js checkout session. Unlike Stripe/PayPal there's no
 * checkout URL -- the modal renders client-side from the checkoutToken.
 * The secretToken never leaves the server; it's used later to verify the
 * transaction response's hash actually came from Helcim. Both expire after
 * 60 minutes.
 */
export async function initializeHelcimCheckout(input: {
  amount: number;
  taxAmount: number;
  invoiceNumber: string;
}): Promise<{ checkoutToken: string; secretToken: string }> {
  const res = await fetch(`${BASE_URL}/helcim-pay/initialize`, {
    method: "POST",
    headers: { "api-token": apiToken(), "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      paymentType: "purchase",
      amount: input.amount,
      currency: "USD",
      paymentMethod: "cc",
      confirmationScreen: true,
      taxAmount: input.taxAmount > 0 ? input.taxAmount : undefined,
      invoiceNumber: input.invoiceNumber,
    }),
  });
  const body = await res.text();
  if (!res.ok) throw new PortalError(`Helcim checkout couldn't start (${res.status}): ${body.slice(0, 300)}`, 502);
  const data = JSON.parse(body) as { checkoutToken?: string; secretToken?: string; errors?: string[] };
  if (!data.checkoutToken || !data.secretToken) {
    throw new PortalError(`Helcim didn't return a checkout session: ${(data.errors || []).join(", ") || "unknown error"}`, 502);
  }
  return { checkoutToken: data.checkoutToken, secretToken: data.secretToken };
}

/**
 * Verifies a HelcimPay.js transaction response against the secretToken from
 * its matching initialize call. `rawTransactionResponse` must be the
 * untouched JSON string from the iFrame's `eventMessage` -- re-parsing and
 * re-building the object ourselves risks reordering keys, which would
 * silently break the hash.
 */
export function verifyHelcimTransaction(
  rawTransactionResponse: string,
  secretToken: string,
): { ok: boolean; data?: Record<string, unknown> } {
  let parsed: { data?: Record<string, unknown>; hash?: string };
  try {
    parsed = JSON.parse(rawTransactionResponse);
  } catch {
    return { ok: false };
  }
  if (!parsed.data || !parsed.hash) return { ok: false };
  const expected = createHash("sha256").update(JSON.stringify(parsed.data) + secretToken).digest("hex");
  return { ok: expected === parsed.hash, data: parsed.data };
}

/**
 * Verifies an incoming Helcim webhook using its HMAC-SHA256 signature. The
 * `webhook-signature` header can list more than one space-delimited
 * "v1,<base64>" entry; any match is accepted.
 */
export function verifyHelcimWebhookSignature(headers: Headers, rawBody: string, verifierToken: string): boolean {
  const signatureHeader = headers.get("webhook-signature") || "";
  const id = headers.get("webhook-id") || "";
  const timestamp = headers.get("webhook-timestamp") || "";
  const signedContent = `${id}.${timestamp}.${rawBody}`;
  const expected = createHmac("sha256", Buffer.from(verifierToken, "base64")).update(signedContent).digest("base64");
  return signatureHeader
    .split(" ")
    .map((entry) => entry.split(",")[1])
    .filter(Boolean)
    .some((sig) => sig === expected);
}

/** A cardTransaction webhook only carries the transaction id -- this fills in the amount/invoiceNumber/status needed to reconcile it against a job. */
export async function getHelcimCardTransaction(id: string): Promise<Record<string, unknown>> {
  const res = await fetch(`${BASE_URL}/card-transactions/${id}`, {
    headers: { "api-token": apiToken(), accept: "application/json" },
  });
  if (!res.ok) throw new PortalError(`Couldn't fetch Helcim transaction ${id} (${res.status})`, 502);
  return (await res.json()) as Record<string, unknown>;
}
