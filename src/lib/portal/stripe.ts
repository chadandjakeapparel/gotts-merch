import Stripe from "stripe";
import { PortalError } from "./http";

/**
 * Lazily constructed so a deploy without STRIPE_SECRET_KEY set doesn't crash
 * on import -- only the routes that actually try to use Stripe fail, with a
 * message that says what's missing.
 */
export function stripeClient(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new PortalError("Stripe isn't connected yet. Set STRIPE_SECRET_KEY to enable payments.", 500);
  return new Stripe(key);
}

/** Verifies the raw webhook body against Stripe's signature header -- never trust an unverified payload. */
export function constructWebhookEvent(payload: string, signature: string): Stripe.Event {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) throw new PortalError("STRIPE_WEBHOOK_SECRET isn't configured.", 500);
  return stripeClient().webhooks.constructEvent(payload, signature, secret);
}
