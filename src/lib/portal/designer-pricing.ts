import { cleanPricingConfig, DEFAULT_PRICING, type PricingConfig } from "@/lib/designer-pricing";
import { db } from "./db";
import { PortalError } from "./http";

export type { PricingConfig, QuantityBreak, RushOption } from "@/lib/designer-pricing";
export { DEFAULT_PRICING, DESIGNER_PRODUCTS, DESIGNER_SIZES } from "@/lib/designer-pricing";

/**
 * Pricing for the Lovable-built Custom Designer (gotts-custom-goods-studio --
 * a separate app with its own Supabase database). Staff edit it here; a
 * daily cron job (see /api/cron/sync-designer-pricing) pushes this row
 * straight into that app's `pricing_settings` table, which its designer
 * already reads from.
 */

/** A DB hiccup degrades to the default rather than failing whatever page asked for it. */
export async function getDesignerPricing(): Promise<PricingConfig> {
  try {
    const sql = await db();
    const [row] = await sql`select config from designer_pricing_settings where id = 1`;
    return row ? cleanPricingConfig(row.config) : DEFAULT_PRICING;
  } catch (error) {
    console.error("[designer-pricing]", error);
    return DEFAULT_PRICING;
  }
}

/** For /portal/admin/designer-pricing (staff-only): replaces the whole config. */
export async function updateDesignerPricing(input: unknown): Promise<PricingConfig> {
  const clean = cleanPricingConfig(input);
  const sql = await db();
  await sql`update designer_pricing_settings set config = ${sql.json(clean)}, updated_at = now() where id = 1`;
  return clean;
}

export async function getDesignerPricingSyncState(): Promise<{ lastSyncedAt: string | null }> {
  const sql = await db();
  const [row] = await sql`select last_synced_at from designer_pricing_settings where id = 1`;
  return { lastSyncedAt: row?.last_synced_at ? new Date(row.last_synced_at).toISOString() : null };
}

/**
 * Pushes the current config into the Lovable app's own `pricing_settings`
 * row via Supabase's REST API, using the service-role key so it bypasses
 * that table's RLS (which otherwise only lets a signed-in admin write).
 * No schema change on that side -- it's the same column its own designer
 * already reads from.
 */
export async function pushDesignerPricingToLovable(): Promise<{ pushed: boolean }> {
  const url = process.env.LOVABLE_SUPABASE_URL;
  const serviceRoleKey = process.env.LOVABLE_SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new PortalError(
      "The designer isn't connected yet. Set LOVABLE_SUPABASE_URL and LOVABLE_SUPABASE_SERVICE_ROLE_KEY.",
      500,
    );
  }

  const config = await getDesignerPricing();
  const res = await fetch(`${url.replace(/\/+$/, "")}/rest/v1/pricing_settings?id=eq.1`, {
    method: "PATCH",
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify({ config, updated_at: new Date().toISOString() }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new PortalError(`Designer sync failed (${res.status}): ${body.slice(0, 300)}`, 502);
  }

  const sql = await db();
  await sql`update designer_pricing_settings set last_synced_at = now() where id = 1`;
  return { pushed: true };
}
