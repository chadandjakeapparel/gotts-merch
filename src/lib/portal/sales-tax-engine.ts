import { db } from "./db";
import { SALES_TAX_STATES, type SalesTaxState } from "./sales-tax";

/**
 * The address-to-jurisdiction lookup, exactly as specified in the FL/NY tax brief's
 * address-lookup/ADDRESS-TO-JURISDICTION.md section 2 -- swappable by design. The rate never
 * comes from the lookup, only the jurisdiction name; getRate() below always reads the rate from
 * this app's own loaded rate tables (sales-tax-data.ts), picked by jurisdiction and tax date.
 */
export type ShipTo = { street: string; street2?: string; city: string; state: string; zip: string; zip4?: string };

export type LookupResult =
  | {
      status: "ok";
      state: "FL" | "NY";
      jurisdiction: string;
      reportingCode?: string;
      matchDetail: string;
      lookupMethod: string;
      lookupVersion: string;
      dataVersion: string;
    }
  | { status: "ambiguous"; candidates: { jurisdiction: string; matchDetail: string }[] }
  | { status: "not_found"; reason: string }
  | { status: "error"; message: string };

export interface JurisdictionLookup {
  name: string;
  lookup(shipTo: ShipTo, taxDate: string): Promise<LookupResult>;
}

/** Fee/decoration categories that count toward NY's clothing $110 test (section 10) and, for FL, get a "needs CPA review" flag (section 9/17) since no rule names them. */
const NY_DECORATION_CATEGORIES = new Set(["setup_fee", "embroidery_charge", "printing_charge", "art_fee"]);
const FL_CPA_REVIEW_CATEGORIES = new Set(["setup_fee", "art_fee", "embroidery_charge"]);

export type TaxLineInput = {
  lineId: string;
  category: string;
  quantity: number;
  unitPrice: number;
  /** Trade/volume discount in dollars, taken at sale -- reduces the taxable base. Never an early-payment discount (those don't reduce tax). */
  tradeDiscount?: number;
};

export type ShippingInput = { amount: number; separatelyStated: boolean } | null;

/** The caller resolves exemption status (see tax-exemptions.ts) before calling the engine -- it stays pure and easy to test against the brief's own invoice cases. */
export type ExemptionCheck = { valid: boolean; flag?: string } | null;

export type CalcInput = {
  taxDate: string;
  shipTo: ShipTo;
  lines: TaxLineInput[];
  shipping: ShippingInput;
  exemption: ExemptionCheck;
  /** FL-SHIP-01: can the customer avoid the shipping charge (e.g. a pickup option)? Resolved by the caller from sales_tax_shipping_policy -- "unknown" (the default) is treated as "no" and flagged, never guessed as "yes". Ignored for NY. */
  flCustomerCanAvoidShipping?: boolean;
};

export type CalcLineResult = {
  lineId: string;
  category: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  taxableBase: number;
  rateApplied: number;
  taxBeforeRounding: number;
  ruleIds: string[];
  flags: string[];
};

export type CalcStatus = "calculated" | "needs_review" | "failed";

export type CalcResult = {
  status: CalcStatus;
  state: string | null;
  jurisdiction: string | null;
  reportingCode: string | null;
  lookupMethod: string | null;
  lookupVersion: string | null;
  lookupDataVersion: string | null;
  rateVersion: string | null;
  ruleVersion: string | null;
  estimatedTax: number | null;
  reason: string;
  flags: string[];
  lines: CalcLineResult[];
};

function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

/** FL TIP 21A01-02: carry to the third decimal, round up to the next cent when that digit is greater than 4. */
function roundFl(raw: number): number {
  const r = round6(raw);
  const thousandths = Math.floor(r * 1000) / 1000;
  const thirdDigit = Math.round((thousandths * 1000) % 10);
  const cents = Math.floor(thousandths * 100) / 100;
  return thirdDigit > 4 ? Math.round((cents + 0.01) * 100) / 100 : Math.round(cents * 100) / 100;
}

/** NY 20 NYCRR 530.1: a fraction less than half a cent is dropped, half a cent or more is a full cent -- ordinary round-half-up. */
function roundNy(raw: number): number {
  return Math.round(round6(raw) * 100) / 100;
}

type FlRateRow = { combinedRatePct: number; stateRatePct: number; countySurtaxPct: number; surtaxCapUsd: number };
type NyRateRow = { combinedRatePct: number; clothingRateUnder110Pct: number | null; reportingCode: string };

export interface RateSource {
  rateVersion: string;
  getFlRate(county: string, taxDate: string): Promise<FlRateRow | null>;
  getNyRate(jurisdiction: string, taxDate: string): Promise<NyRateRow | null>;
}

/** Reads rates from this app's own loaded tables -- never from the lookup engine, per the brief's rule 1 in section 2. */
export async function dbRateSource(): Promise<RateSource> {
  const sql = await db();
  const [flLoad] = await sql`select version, loaded_at from sales_tax_data_load where kind = 'fl_rates' order by loaded_at desc limit 1`;
  const [nyLoad] = await sql`select version, loaded_at from sales_tax_data_load where kind = 'ny_rates' order by loaded_at desc limit 1`;
  const rateVersion = `fl:${flLoad?.version ?? "unloaded"};ny:${nyLoad?.version ?? "unloaded"}`;
  return {
    rateVersion,
    async getFlRate(county, taxDate) {
      const year = Number(taxDate.slice(0, 4));
      // Normalized match ("st." vs "st", case) so a lookup engine's own spelling of a county name
      // (e.g. "Saint Johns") still finds the row -- this only widens what counts as a name match,
      // never the rate itself, so a genuine miss still safely declines rather than guessing.
      const [row] = await sql`
        select combined_rate_pct, state_rate_pct, county_surtax_pct, surtax_item_cap_usd
        from sales_tax_fl_rates
        where lower(replace(replace(county, '.', ''), 'saint ', 'st ')) = lower(replace(replace(${county}, '.', ''), 'saint ', 'st '))
          and calendar_year = ${year}`;
      if (!row) return null;
      return {
        combinedRatePct: Number(row.combined_rate_pct),
        stateRatePct: Number(row.state_rate_pct),
        countySurtaxPct: Number(row.county_surtax_pct),
        surtaxCapUsd: Number(row.surtax_item_cap_usd),
      };
    },
    async getNyRate(jurisdiction, taxDate) {
      const [row] = await sql`
        select combined_rate_pct, clothing_rate_under_110_pct, reporting_code
        from sales_tax_ny_rates
        where jurisdiction = ${jurisdiction} and effective_from <= ${taxDate} and (effective_to is null or effective_to >= ${taxDate})
        order by effective_from desc limit 1`;
      if (!row) return null;
      return {
        combinedRatePct: Number(row.combined_rate_pct),
        clothingRateUnder110Pct: row.clothing_rate_under_110_pct == null ? null : Number(row.clothing_rate_under_110_pct),
        reportingCode: String(row.reporting_code),
      };
    },
  };
}

export async function getRuleVersion(): Promise<string> {
  const sql = await db();
  const [row] = await sql`select rules_version from sales_tax_rules limit 1`;
  return row ? String(row.rules_version) : "unloaded";
}

function flLine(l: TaxLineInput, rate: FlRateRow): CalcLineResult {
  const discount = l.tradeDiscount ?? 0;
  const lineTotal = l.quantity * l.unitPrice - discount;
  const flags: string[] = [];
  if (FL_CPA_REVIEW_CATEGORIES.has(l.category)) {
    flags.push(l.category === "embroidery_charge" ? "FL embroidery: needs CPA review" : "setup/art fee: needs CPA review");
  }
  // Surtax cap (s. 212.054): applies per individual item, not per line. If a single unit's price
  // already exceeds the cap, split that unit's own price; otherwise the cap can only matter if the
  // whole line is being treated as one item, which the sandbox does not assume (flagged instead).
  if (l.unitPrice > rate.surtaxCapUsd) {
    const perUnitSurtaxable = rate.surtaxCapUsd;
    const perUnitExempt = l.unitPrice - rate.surtaxCapUsd;
    const taxBeforeRounding =
      l.quantity * (perUnitSurtaxable * (rate.countySurtaxPct / 100) + (perUnitSurtaxable + perUnitExempt) * (rate.stateRatePct / 100)) -
      discount * (rate.combinedRatePct / 100);
    return {
      lineId: l.lineId,
      category: l.category,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      discount,
      taxableBase: lineTotal,
      rateApplied: rate.combinedRatePct / 100,
      taxBeforeRounding,
      ruleIds: ["FL-SURTAX-01"],
      flags,
    };
  }
  if (lineTotal > rate.surtaxCapUsd) {
    flags.push("line over $5,000: confirm items are not treated as 'normally sold in bulk' (s. 212.054)");
  }
  const ruleId =
    l.category === "clothing"
      ? "FL-CLOTH-01"
      : l.category === "printing_charge" || l.category === "embroidery_charge"
        ? "FL-PRINT-01"
        : "FL-PROMO-01";
  return {
    lineId: l.lineId,
    category: l.category,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    discount,
    taxableBase: lineTotal,
    rateApplied: rate.combinedRatePct / 100,
    taxBeforeRounding: lineTotal * (rate.combinedRatePct / 100),
    ruleIds: [ruleId],
    flags,
  };
}

/** NY clothing $110-per-item test (section 10): decoration fees on the same invoice are spread evenly across clothing quantity -- the brief's own test spreads a single setup fee this way and flags the allocation method as unconfirmed. */
function nyClothingLines(clothingLines: TaxLineInput[], feeLines: TaxLineInput[], rate: NyRateRow): CalcLineResult[] {
  const feeTotal = feeLines.reduce((sum, f) => sum + f.quantity * f.unitPrice - (f.tradeDiscount ?? 0), 0);
  const clothingQty = clothingLines.reduce((sum, l) => sum + l.quantity, 0);
  const perItemFee = clothingQty > 0 ? feeTotal / clothingQty : 0;
  const anyAllocated = feeLines.length > 0 && clothingQty > 0;
  const results: CalcLineResult[] = [];

  for (const l of clothingLines) {
    const discount = l.tradeDiscount ?? 0;
    const lineTotal = l.quantity * l.unitPrice - discount;
    const perItemPrice = l.unitPrice + perItemFee;
    const exempt = perItemPrice < 110;
    const rateApplied = exempt ? (rate.clothingRateUnder110Pct ?? 0) / 100 : rate.combinedRatePct / 100;
    const flags = anyAllocated ? ["fee allocation method for $110 test: needs CPA review"] : [];
    results.push({
      lineId: l.lineId,
      category: l.category,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      discount,
      taxableBase: lineTotal,
      rateApplied,
      taxBeforeRounding: lineTotal * rateApplied,
      ruleIds: exempt ? ["NY-CLOTH-01"] : ["NY-CLOTH-03"],
      flags,
    });
  }
  // A fee line follows the clothing it decorates: taxable at the same rate the $110 test produced
  // for that clothing (same reasoning TSB-A-11(15)S gives for the fee counting toward the test).
  // With more than one clothing line on the invoice this picks the least favorable (highest) rate
  // among them, since the data model has no way to say which fee belongs to which clothing line.
  const feeRate = results.length ? Math.max(...results.map((r) => r.rateApplied)) : rate.combinedRatePct / 100;
  for (const f of feeLines) {
    const discount = f.tradeDiscount ?? 0;
    const lineTotal = f.quantity * f.unitPrice - discount;
    const flags = ["fee allocation method for $110 test: needs CPA review"];
    if (f.category === "setup_fee" || f.category === "art_fee") flags.push("NY setup/art fee: needs CPA review");
    results.push({
      lineId: f.lineId,
      category: f.category,
      quantity: f.quantity,
      unitPrice: f.unitPrice,
      discount,
      taxableBase: lineTotal,
      rateApplied: feeRate,
      taxBeforeRounding: lineTotal * feeRate,
      ruleIds: ["NY-FEE-01"],
      flags,
    });
  }
  return results;
}

function nyOtherLine(l: TaxLineInput, rate: NyRateRow): CalcLineResult {
  const discount = l.tradeDiscount ?? 0;
  const lineTotal = l.quantity * l.unitPrice - discount;
  const rateApplied = rate.combinedRatePct / 100;
  const flags: string[] = [];
  if (l.category === "setup_fee" || l.category === "art_fee") flags.push("NY setup/art fee: needs CPA review");
  return {
    lineId: l.lineId,
    category: l.category,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    discount,
    taxableBase: lineTotal,
    rateApplied,
    taxBeforeRounding: lineTotal * rateApplied,
    ruleIds: ["NY-PROMO-01"],
    flags,
  };
}

function needsReview(reason: string, flags: string[] = []): CalcResult {
  return {
    status: "needs_review",
    state: null,
    jurisdiction: null,
    reportingCode: null,
    lookupMethod: null,
    lookupVersion: null,
    lookupDataVersion: null,
    rateVersion: null,
    ruleVersion: null,
    estimatedTax: null,
    reason,
    flags,
    lines: [],
  };
}

function failed(reason: string): CalcResult {
  return { ...needsReview(reason), status: "failed" };
}

/**
 * Calculates FL/NY sales tax for one invoice, following the brief's section 6 order. Pure given
 * its inputs -- the caller resolves the ship-to, lines, shipping and exemption status first (see
 * tax-exemptions.ts for exemptions), and never touches a real invoice total, PDF, email or
 * payment amount with the result. "Sandbox estimate. Not tax collected." until a state is live.
 */
export async function calculateTax(
  input: CalcInput,
  lookup: JurisdictionLookup,
  rates: RateSource,
  ruleVersion: string,
): Promise<CalcResult> {
  const state = input.shipTo.state.trim().toUpperCase();
  if (!SALES_TAX_STATES.includes(state as SalesTaxState)) {
    return {
      status: "calculated",
      state,
      jurisdiction: null,
      reportingCode: null,
      lookupMethod: null,
      lookupVersion: null,
      lookupDataVersion: null,
      rateVersion: rates.rateVersion,
      ruleVersion,
      estimatedTax: 0,
      reason: "outside FL/NY; not collecting in this state",
      flags: [],
      lines: [],
    };
  }

  let lookupResult: LookupResult;
  try {
    lookupResult = await lookup.lookup(input.shipTo, input.taxDate);
  } catch (err) {
    return failed(err instanceof Error ? err.message : "Jurisdiction lookup failed.");
  }
  if (lookupResult.status === "error") return failed(lookupResult.message);
  if (lookupResult.status === "not_found") return needsReview(`address not resolved: ${lookupResult.reason}`, ["unresolved address"]);
  if (lookupResult.status === "ambiguous") {
    return needsReview(
      `address ambiguous between ${lookupResult.candidates.map((c) => c.jurisdiction).join(", ")}`,
      ["ambiguous address"],
    );
  }

  const jurisdiction = lookupResult.jurisdiction;
  const rateRow = state === "FL" ? await rates.getFlRate(jurisdiction, input.taxDate) : await rates.getNyRate(jurisdiction, input.taxDate);
  if (!rateRow) return needsReview(`no rate on file for ${jurisdiction} on ${input.taxDate}`, ["rate data missing"]);

  if (input.exemption?.valid) {
    return {
      status: "calculated",
      state,
      jurisdiction,
      reportingCode: state === "NY" ? (rateRow as NyRateRow).reportingCode : null,
      lookupMethod: lookupResult.lookupMethod,
      lookupVersion: lookupResult.lookupVersion,
      lookupDataVersion: lookupResult.dataVersion,
      rateVersion: rates.rateVersion,
      ruleVersion,
      estimatedTax: 0,
      reason: "exempt customer",
      flags: [],
      lines: input.lines.map((l) => ({
        lineId: l.lineId,
        category: l.category,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        discount: l.tradeDiscount ?? 0,
        taxableBase: 0,
        rateApplied: 0,
        taxBeforeRounding: 0,
        ruleIds: state === "FL" ? ["FL-RESALE-01"] : ["NY-RESALE-01"],
        flags: [],
      })),
    };
  }

  let lines: CalcLineResult[];
  if (state === "FL") {
    const rate = rateRow as FlRateRow;
    lines = input.lines.map((l) => flLine(l, rate));
  } else {
    const rate = rateRow as NyRateRow;
    const clothingLines = input.lines.filter((l) => l.category === "clothing");
    const feeLines = input.lines.filter((l) => NY_DECORATION_CATEGORIES.has(l.category));
    const otherLines = input.lines.filter((l) => l.category !== "clothing" && !NY_DECORATION_CATEGORIES.has(l.category));
    lines = [...nyClothingLines(clothingLines, feeLines, rate), ...otherLines.map((l) => nyOtherLine(l, rate))];
  }

  const invoiceFlags = new Set<string>();
  if (input.exemption && !input.exemption.valid && input.exemption.flag) invoiceFlags.add(input.exemption.flag);
  for (const l of lines) for (const f of l.flags) invoiceFlags.add(f);
  // An unmapped category is taxed as an ordinary taxable good (the safer default for a seller)
  // but always flagged, since no one has actually said whether it belongs in one of the brief's
  // taxability buckets.
  if (input.lines.some((l) => !l.category)) invoiceFlags.add("one or more lines have no tax category set: needs review");

  let shippingTax = 0;
  if (input.shipping && input.shipping.amount > 0) {
    const anyTaxableLine = lines.some((l) => l.taxBeforeRounding > 0);
    if (state === "FL") {
      const rate = rateRow as FlRateRow;
      const canAvoid = input.flCustomerCanAvoidShipping === true;
      if (!input.shipping.separatelyStated) {
        shippingTax = input.shipping.amount * (rate.combinedRatePct / 100);
      } else if (canAvoid) {
        shippingTax = 0;
      } else {
        shippingTax = input.shipping.amount * (rate.combinedRatePct / 100);
        invoiceFlags.add("FL shipping taxability depends on whether customer can avoid the charge");
      }
    } else {
      const rate = rateRow as NyRateRow;
      shippingTax = anyTaxableLine ? input.shipping.amount * (rate.combinedRatePct / 100) : 0;
    }
  }

  const rawTotal = lines.reduce((sum, l) => sum + l.taxBeforeRounding, 0) + shippingTax;
  const estimatedTax = state === "FL" ? roundFl(rawTotal) : roundNy(rawTotal);

  return {
    status: "calculated",
    state,
    jurisdiction,
    reportingCode: state === "NY" ? (rateRow as NyRateRow).reportingCode : null,
    lookupMethod: lookupResult.lookupMethod,
    lookupVersion: lookupResult.lookupVersion,
    lookupDataVersion: lookupResult.dataVersion,
    rateVersion: rates.rateVersion,
    ruleVersion,
    estimatedTax,
    reason: "per-line taxability",
    flags: [...invoiceFlags],
    lines,
  };
}
