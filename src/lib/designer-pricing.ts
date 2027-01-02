/**
 * Pricing shape for the Lovable-built Custom Designer (gotts-custom-goods-studio
 * -- a separate app with its own Supabase database). Kept here, with no
 * server-only imports, so client components can use the types/defaults
 * directly; the DB-touching reads/writes live in ./portal/designer-pricing.
 * Same shape as that app's PricingConfig type (src/lib/pricing.ts there).
 */

import { productSizes, type Decoration, type Product } from "@/lib/designer-catalog";

export type QuantityBreak = { min: number; discount: number };
export type RushOption = { id: string; label: string; days: string; surcharge: number };

/** Every decoration method but printing, which is priced by ink color. */
export type OtherDecoration = Exclude<Decoration, "Printed">;
export const OTHER_DECORATIONS: OtherDecoration[] = ["Embroidered", "Embossed", "Engraved"];

export type PricingConfig = {
  /** Blank product price per piece, by product id. */
  basePrice: Record<string, number>;
  /** Delivery fee per piece, built into the price, by product id. */
  deliveryPerUnit: Record<string, number>;
  /** Extra per piece for a size, by size label. */
  sizeUpcharge: Record<string, number>;
  /** A product's own price for a size ("16 oz"), by product id then size; replaces the base price and the extra above. */
  sizePrices: Record<string, Record<string, number>>;
  printFirstColor: number;
  printExtraColor: number;
  maxColors: number;
  /** Charge per decorated side for the methods that aren't priced by ink color. 0 means not set yet. */
  decorationPrice: Record<OtherDecoration, number>;
  quantityBreaks: QuantityBreak[];
  rushOptions: RushOption[];
};

export const DESIGNER_SIZES = ["S", "M", "L", "XL", "2XL", "3XL"];

export const DEFAULT_PRICING: PricingConfig = {
  basePrice: { tee: 8.5, longsleeve: 12, crew: 18, hoodie: 24 },
  deliveryPerUnit: { tee: 0.75, longsleeve: 0.9, crew: 1.25, hoodie: 1.5 },
  sizeUpcharge: { "2XL": 2, "3XL": 3 },
  sizePrices: {},
  printFirstColor: 2.5,
  printExtraColor: 0.75,
  maxColors: 4,
  decorationPrice: { Embroidered: 0, Embossed: 0, Engraved: 0 },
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

/** Per-product size prices; blanks and zeros are dropped so the base price shows through. */
function cleanSizePrices(value: unknown): PricingConfig["sizePrices"] {
  const out: PricingConfig["sizePrices"] = {};
  for (const [productId, sizes] of Object.entries(asRecord(value))) {
    const prices = Object.entries(asRecord(sizes))
      .map(([size, n]) => [size.trim().slice(0, 40), Math.min(Number(n), 100000)] as const)
      .filter(([size, n]) => size && Number.isFinite(n) && n > 0);
    if (prices.length) out[productId.slice(0, 80)] = Object.fromEntries(prices);
  }
  return out;
}

function cleanDecorationPrice(value: unknown): PricingConfig["decorationPrice"] {
  const raw = asRecord(value);
  const money = (key: OtherDecoration) => {
    const n = Number(raw[key]);
    return Number.isFinite(n) && n >= 0 ? Math.min(n, 100000) : 0;
  };
  return { Embroidered: money("Embroidered"), Embossed: money("Embossed"), Engraved: money("Engraved") };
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
    sizePrices: cleanSizePrices(r.sizePrices),
    printFirstColor: Number.isFinite(printFirstColor) && printFirstColor >= 0 ? printFirstColor : DEFAULT_PRICING.printFirstColor,
    printExtraColor: Number.isFinite(printExtraColor) && printExtraColor >= 0 ? printExtraColor : DEFAULT_PRICING.printExtraColor,
    maxColors: Number.isFinite(maxColors) && maxColors >= 1 && maxColors <= 12 ? maxColors : DEFAULT_PRICING.maxColors,
    decorationPrice: cleanDecorationPrice(r.decorationPrice),
    quantityBreaks: cleanQuantityBreaks(r.quantityBreaks),
    rushOptions: cleanRushOptions(r.rushOptions),
  };
}

/** The blank price of one piece in this size. */
export function unitPrice(config: PricingConfig, productId: string, size: string): number {
  return config.sizePrices[productId]?.[size] ?? config.basePrice[productId] ?? 0;
}

/** The cheapest blank price among a product's sizes, for "from $x". */
export function startingPrice(config: PricingConfig, product: Pick<Product, "id" | "sizes">): number {
  return Math.min(...productSizes(product).map((size) => unitPrice(config, product.id, size)));
}

type Priceable = Pick<Product, "id" | "decoration" | "sizes">;

/** What's still missing before a product can be sold, or nothing if it's ready. */
export function missingPrice(config: PricingConfig, product: Priceable): "base" | OtherDecoration | null {
  // Every size needs a price, from its own box or the base price.
  if (startingPrice(config, product) <= 0) return "base";
  const method = product.decoration ?? "Printed";
  return method !== "Printed" && (config.decorationPrice[method] ?? 0) <= 0 ? method : null;
}

/** A product without its prices isn't for sale: it would go out without charging for the item or the decorating. */
export function isPriced(config: PricingConfig, product: Priceable): boolean {
  return missingPrice(config, product) === null;
}

export interface PriceInput {
  productId: string;
  /** Pieces ordered per size label. */
  quantities: Record<string, number>;
  /** Ink colours on each side of the product; 0 means the side is blank. */
  sideColors: number[];
  /** How the product is decorated; printing if not given. */
  decoration?: Decoration;
  /** Chosen turnaround; unknown or missing means no rush charge. */
  rushId?: string;
}

export interface PriceResult {
  quantity: number;
  garments: number;
  printing: number;
  sizeUpcharges: number;
  /** Goods before the quantity discount: garments, printing and size extras. */
  subtotal: number;
  discountRate: number;
  discount: number;
  rushRate: number;
  rush: number;
  /** Per-piece delivery fees for the whole order; not discounted and not marked up by rush. */
  delivery: number;
  total: number;
  each: number;
  /** The next quantity break the order has not reached yet, if any. */
  nextBreak: QuantityBreak | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Same pricing engine the designer's own (now-retired) Supabase-backed app used -- kept in sync here since this is the single copy now. */
export function calculatePrice(config: PricingConfig, input: PriceInput): PriceResult {
  let quantity = 0;
  let garments = 0;
  let sizeUpcharges = 0;
  for (const [size, raw] of Object.entries(input.quantities)) {
    const count = Math.max(0, Math.floor(raw));
    quantity += count;
    garments += count * unitPrice(config, input.productId, size);
    // A size with its own price already includes whatever extra it costs.
    if (config.sizePrices[input.productId]?.[size] === undefined) sizeUpcharges += count * (config.sizeUpcharge[size] ?? 0);
  }

  let printEach = 0;
  for (const colors of input.sideColors) {
    if (colors <= 0) continue;
    const method = input.decoration ?? "Printed";
    if (method === "Printed") {
      const charged = Math.min(colors, config.maxColors);
      printEach += config.printFirstColor + (charged - 1) * config.printExtraColor;
    } else {
      printEach += config.decorationPrice[method] ?? 0;
    }
  }

  const printing = quantity * printEach;
  const subtotal = garments + printing + sizeUpcharges;

  const breaks = [...config.quantityBreaks].sort((a, b) => a.min - b.min);
  let discountRate = 0;
  let nextBreak: QuantityBreak | null = null;
  for (const b of breaks) {
    if (quantity >= b.min) discountRate = b.discount;
    else if (!nextBreak) nextBreak = b;
  }

  const discount = round2(subtotal * discountRate);
  const rushRate = config.rushOptions.find((o) => o.id === input.rushId)?.surcharge ?? 0;
  const rush = round2((subtotal - discount) * rushRate);
  const delivery = round2(quantity * (config.deliveryPerUnit[input.productId] ?? 0));
  const total = round2(subtotal - discount + rush + delivery);
  return {
    quantity,
    garments: round2(garments),
    printing: round2(printing),
    sizeUpcharges: round2(sizeUpcharges),
    subtotal: round2(subtotal),
    discountRate,
    discount,
    rushRate,
    rush,
    delivery,
    total,
    each: quantity > 0 ? round2(total / quantity) : 0,
    nextBreak,
  };
}
