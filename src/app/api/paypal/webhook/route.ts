import { NextResponse } from "next/server";
import { markJobPaymentPaidByPaypalInvoice, markJobPaymentPaidByPaypalOrder } from "@/lib/portal/jobs";
import { capturePaypalOrder, verifyPaypalWebhook } from "@/lib/portal/paypal";

export const maxDuration = 30;

/**
 * PayPal's webhook. Registered in the PayPal Developer Dashboard against
 * https://<your-site>/api/paypal/webhook, with PAYPAL_WEBHOOK_ID set to
 * the id that registration gives. Public and unauthenticated by design --
 * the verification call below (a round-trip back to PayPal) is what
 * proves a request actually came from PayPal, the same role a portal
 * login plays elsewhere.
 *
 * CHECKOUT.ORDER.APPROVED is the old Orders-API flow (PayPal doesn't
 * auto-capture an order placed that way, so this is where the capture
 * happens) -- kept only for any order already in flight from before
 * PayPal moved to hosted Invoices; new payments no longer create one.
 * INVOICING.INVOICE.PAID is the current flow: an invoice is already fully
 * paid by the time this fires, no separate capture step needed.
 */
export async function POST(request: Request) {
  const rawBody = await request.text();

  let verified: boolean;
  try {
    verified = await verifyPaypalWebhook(request.headers, rawBody);
  } catch (error) {
    console.error("[paypal webhook] verification call failed", error);
    return NextResponse.json({ ok: false, error: "Verification failed." }, { status: 400 });
  }
  if (!verified) return NextResponse.json({ ok: false, error: "Invalid signature." }, { status: 400 });

  const event = JSON.parse(rawBody) as {
    event_type?: string;
    resource?: { id?: string; invoice?: { id?: string } };
  };

  if (event.event_type === "CHECKOUT.ORDER.APPROVED") {
    const orderId = event.resource?.id;
    if (orderId) {
      const capture = await capturePaypalOrder(orderId);
      if (capture.status === "COMPLETED") await markJobPaymentPaidByPaypalOrder(orderId);
    }
  } else if (event.event_type === "INVOICING.INVOICE.PAID") {
    // The invoice sits a level deeper here than CHECKOUT.ORDER.APPROVED's
    // resource.id -- PayPal nests it as resource.invoice.id for invoicing events.
    const invoiceId = event.resource?.invoice?.id;
    if (invoiceId) await markJobPaymentPaidByPaypalInvoice(invoiceId);
  }

  return NextResponse.json({ ok: true });
}
