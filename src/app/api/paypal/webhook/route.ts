import { NextResponse } from "next/server";
import { markJobPaymentPaidByPaypalOrder } from "@/lib/portal/jobs";
import { capturePaypalOrder, verifyPaypalWebhook } from "@/lib/portal/paypal";

export const maxDuration = 30;

/**
 * PayPal's webhook. Registered in the PayPal Developer Dashboard against
 * https://<your-site>/api/paypal/webhook, with PAYPAL_WEBHOOK_ID set to
 * the id that registration gives. Public and unauthenticated by design --
 * the verification call below (a round-trip back to PayPal) is what
 * proves a request actually came from PayPal, the same role a portal
 * login plays elsewhere. PayPal doesn't auto-capture an order placed this
 * way, so this is also where the actual capture happens, once the buyer's
 * approval is confirmed.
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

  const event = JSON.parse(rawBody) as { event_type?: string; resource?: { id?: string } };

  if (event.event_type === "CHECKOUT.ORDER.APPROVED") {
    const orderId = event.resource?.id;
    if (orderId) {
      const capture = await capturePaypalOrder(orderId);
      if (capture.status === "COMPLETED") await markJobPaymentPaidByPaypalOrder(orderId);
    }
  }

  return NextResponse.json({ ok: true });
}
