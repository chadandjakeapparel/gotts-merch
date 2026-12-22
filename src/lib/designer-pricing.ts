/**
 * Pricing shape for the Lovable-built Custom Designer (gotts-custom-goods-studio
 * -- a separate app with its own Supabase database). Kept here, with no
 * server-only imports, so client components can use the types/defaults
 * directly; the DB-touching reads/writes live in ./portal/designer-pricing.
 * Same shape as that app's PricingConfig type (src/lib/pricing.ts there).
 */

export type QuantityBreak = { min: number; discount: number };
export type RushOption = { id: string; label: string; days: string; surcharge: number };

export type PricingConfig = {
  /** Blank product price per piece, by product id. */
  basePrice: Record<string, number>;
  /** Delivery fee per piece, built into the price, by product id. */
  deliveryPerUnit: Record<string, number>;
  /** Extra per piece for a size, by size label. */
  sizeUpcharge: Record<string, number>;
  printFirstColor: number;
  printExtraColor: number;
  maxColors: number;
  quantityBreaks: QuantityBreak[];
  rushOptions: RushOption[];
};

/**
 * The designer's product catalog lives in that app's own catalog.ts, not
 * here -- these just mirror its current ids/labels so this screen can show
 * readable names instead of raw ids. Keep in sync by hand until the catalog
 * itself also moves out of per-app code (tracked separately).
 */
export const DESIGNER_PRODUCTS: { id: string; name: string }[] = [
  { id: "tee", name: "Classic T-Shirt" },
  { id: "longsleeve", name: "Long Sleeve Tee" },
  { id: "crew", name: "Crewneck Sweatshirt" },
  { id: "hoodie", name: "Pullover Hoodie" },
];
export const DESIGNER_SIZES = ["S", "M", "L", "XL", "2XL", "3XL"];

export const DEFAULT_PRICING: PricingConfig = {
  basePrice: { tee: 8.5, longsleeve: 12, crew: 18, hoodie: 24 },
  deliveryPerUnit: { tee: 0.75, longsleeve: 0.9, crew: 1.25, hoodie: 1.5 },
  sizeUpcharge: { "2XL": 2, "3XL": 3 },
  printFirstColor: 2.5,
  printExtraColor: 0.75,
  maxColors: 4,
  quantityBreaks: [
    { min: 1, discount: 0 },
    { min: 12, discount: 0.15 },
    { min: 24, discount: 0.25 },
    { min: 50, discount: 0.35 },
    { min: 100, discount: 0.45 },
  ],
  rushOptions: [
    { id: "standard", label: "Standard", days: "10 business days", surcharge: 0 },
    { id: "rush", label: "Rush", days: "5 business days", surcharge: 0.25 },
    { id: "express", label: "Express", days: "3 business days", surcharge: 0.5 },
  ],
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function cleanMoneyMap(value: unknown, fallback: Record<string, number>): Record<string, number> {
  const raw = asRecord(value);
  const keys = new Set([...Object.keys(fallback), ...Object.keys(raw)]);
  const out: Record<string, number> = {};
  for (const key of keys) {
    const n = Number(raw[key]);
    out[key.trim().slice(0, 40)] = Number.isFinite(n) && n >= 0 ? Math.min(n, 100000) : (fallback[key] ?? 0);
  }
  return out;
}

function cleanQuantityBreaks(value: unknown): QuantityBreak[] {
  const arr = Array.isArray(value) ? value : [];
  const out = arr
    .map((row): QuantityBreak | null => {
      const r = asRecord(row);
      const min = Math.round(Number(r.min));
      const discount = Number(r.discount);
      if (!Number.isFinite(min) || min < 1) return null;
      if (!Number.isFinite(discount) || discount < 0 || discount > 0.95) return null;
      return { min: Math.min(min, 100000), discount };
    })
    .filter((b): b is QuantityBreak => b !== null)
    .slice(0, 20);
  return out.length ? out : DEFAULT_PRICING.quantityBreaks;
}

function cleanRushOptions(value: unknown): RushOption[] {
  const arr = Array.isArray(value) ? value : [];
  const out = arr
    .map((row): RushOption | null => {
      const r = asRecord(row);
      const id = String(r.id ?? "").trim().slice(0, 40);
      const label = String(r.label ?? "").trim().slice(0, 40);
      const days = String(r.days ?? "").trim().slice(0, 40);
      const surcharge = Number(r.surcharge);
      if (!id || !label || !Number.isFinite(surcharge) || surcharge < 0 || surcharge > 5) return null;
      return { id, label, days, surcharge };
    })
    .filter((r): r is RushOption => r !== null)
    .slice(0, 8);
  return out.length ? out : DEFAULT_PRICING.rushOptions;
}

/** Fills in anything missing or invalid from the stored row with the default, rather than rejecting the whole save. */
export function cleanPricingConfig(raw: unknown): PricingConfig {
  const r = asRecord(raw);
  const printFirstColor = Number(r.printFirstColor);
  const printExtraColor = Number(r.printExtraColor);
  const maxColors = Math.round(Number(r.maxColors));
  return {
    basePrice: cleanMoneyMap(r.basePrice, DEFAULT_PRICING.basePrice),
    deliveryPerUnit: cleanMoneyMap(r.deliveryPerUnit, DEFAULT_PRICING.deliveryPerUnit),
    sizeUpcharge: cleanMoneyMap(r.sizeUpcharge, DEFAULT_PRICING.sizeUpcharge),
    printFirstColor: Number.isFinite(printFirstColor) && printFirstColor >= 0 ? printFirstColor : DEFAULT_PRICING.printFirstColor,
    printExtraColor: Number.isFinite(printExtraColor) && printExtraColor >= 0 ? printExtraColor : DEFAULT_PRICING.printExtraColor,
    maxColors: Number.isFinite(maxColors) && maxColors >= 1 && maxColors <= 12 ? maxColors : DEFAULT_PRICING.maxColors,
    quantityBreaks: cleanQuantityBreaks(r.quantityBreaks),
    rushOptions: cleanRushOptions(r.rushOptions),
  };
}
