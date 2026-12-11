import type Stripe from "stripe";
import { NextResponse } from "next/server";
import { markJobPaymentStatus } from "@/lib/portal/jobs";
import { constructWebhookEvent } from "@/lib/portal/stripe";

/**
 * Stripe's webhook. Registered in the Stripe dashboard (or via the API)
 * against https://<your-site>/api/stripe/webhook, with STRIPE_WEBHOOK_SECRET
 * set to that endpoint's signing secret. Public and unauthenticated by
 * design -- the signature check below is what proves a request actually
 * came from Stripe, same role a portal login plays elsewhere.
 */
export async function POST(request: Request) {
  const signature = request.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ ok: false, error: "Missing signature." }, { status: 400 });

  // The signature is computed over the exact raw bytes Stripe sent -- read
  // as text, never parsed and re-serialized, or verification would fail.
  const payload = await request.text();

  let event: Stripe.Event;
  try {
    event = constructWebhookEvent(payload, signature);
  } catch (error) {
    console.error("[stripe webhook] signature verification failed", error);
    return NextResponse.json({ ok: false, error: "Invalid signature." }, { status: 400 });
  }

  if (event.type === "checkout.session.completed" || event.type === "checkout.session.expired") {
    const session = event.data.object as Stripe.Checkout.Session;
    if (event.type === "checkout.session.completed" && session.payment_status === "paid") {
      await markJobPaymentStatus(session.id, "paid");
    } else if (event.type === "checkout.session.expired") {
      await markJobPaymentStatus(session.id, "expired");
    }
  }

  return NextResponse.json({ ok: true });
}
