import { db } from "./db";
import { PortalError } from "./http";
import type { JobPaymentProvider } from "./types";

export type PaymentProcessorSettings = Record<JobPaymentProvider, boolean>;

/** Fixed display/fallback order -- also what a job falls back to if its requested provider isn't (or is no longer) enabled. */
export const PROVIDER_ORDER: JobPaymentProvider[] = ["helcim", "paypal", "stripe"];

// If the settings row is somehow missing (it's seeded by the schema migration, so this shouldn't
// happen), fall back to the same PayPal-only default that seed uses, rather than leaving customers
// with no way to pay at all.
function toSettings(r: Record<string, unknown> | undefined): PaymentProcessorSettings {
  if (!r) return { stripe: false, paypal: true, helcim: false };
  return { stripe: Boolean(r.stripe_enabled), paypal: Boolean(r.paypal_enabled), helcim: Boolean(r.helcim_enabled) };
}

export async function getPaymentProcessorSettings(): Promise<PaymentProcessorSettings> {
  const sql = await db();
  const [row] = await sql`select * from payment_processor_settings where id = 1`;
  return toSettings(row);
}

export async function setPaymentProcessorSettings(settings: PaymentProcessorSettings): Promise<void> {
  if (!settings.stripe && !settings.paypal && !settings.helcim) {
    throw new PortalError("Check at least one processor -- customers need at least one way to pay.");
  }
  const sql = await db();
  await sql`
    update payment_processor_settings
    set stripe_enabled = ${settings.stripe}, paypal_enabled = ${settings.paypal}, helcim_enabled = ${settings.helcim}, updated_at = now()
    where id = 1`;
}

export function enabledProviders(settings: PaymentProcessorSettings): JobPaymentProvider[] {
  return PROVIDER_ORDER.filter((p) => settings[p]);
}

/** The provider to actually use: the requested one if it's enabled, else whichever enabled one comes first in PROVIDER_ORDER. */
export function resolveProvider(settings: PaymentProcessorSettings, requested?: JobPaymentProvider): JobPaymentProvider {
  if (requested && settings[requested]) return requested;
  const fallback = enabledProviders(settings)[0];
  if (!fallback) throw new PortalError("No payment processor is enabled right now. Ask an admin to check one under Credit Card Processing.", 500);
  return fallback;
}
