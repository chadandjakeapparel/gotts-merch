/**
 * Taxability buckets from the FL/NY research brief (section 5: product_tax_category). Every
 * product and catalog item gets mapped to one of these so the calculation engine (Phase 2) knows
 * how to treat it -- a blank/unmapped value means "needs review", not "not taxable".
 *
 * Kept in its own file (no db.ts import) so client components can import it directly --
 * sales-tax.ts re-exports it for server code that already imports from there.
 */
export const TAX_CATEGORIES: { key: string; label: string }[] = [
  { key: "clothing", label: "Clothing / apparel" },
  { key: "drinkware", label: "Drinkware" },
  { key: "promo_goods", label: "Promotional goods (bags, pens, etc.)" },
  { key: "printing_charge", label: "Printing charge" },
  { key: "embroidery_charge", label: "Embroidery charge" },
  { key: "setup_fee", label: "Setup / digitizing fee" },
  { key: "art_fee", label: "Art fee" },
  { key: "shipping", label: "Shipping / handling" },
  { key: "other", label: "Other" },
];

const TAX_CATEGORY_KEYS = new Set(TAX_CATEGORIES.map((c) => c.key));

/** Blank is a valid value (needs_review); anything else must be one of the known buckets. */
export function normalizeTaxCategory(value: unknown): string {
  const v = typeof value === "string" ? value.trim() : "";
  return TAX_CATEGORY_KEYS.has(v) ? v : "";
}
