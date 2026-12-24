import { db } from "./db";
import {
  SALES_TAX_STATES,
  getSalesTaxShippingPolicies,
  getSalesTaxStateSettings,
  type SalesTaxState,
} from "./sales-tax";
import {
  calculateTax,
  dbRateSource,
  getRuleVersion,
  type CalcResult,
  type ShipTo,
  type ShippingInput,
  type TaxLineInput,
} from "./sales-tax-engine";
import { createOpenTaxRateLookup } from "./sales-tax-lookup";
import { resolveExemption } from "./tax-exemptions";

const lookup = createOpenTaxRateLookup(process.env.OPENTAXRATE_API_KEY);

export type EstimateInput = {
  invoiceKind: string;
  invoiceId: string;
  taxDate: string;
  customerId: number | null;
  shipTo: ShipTo;
  lines: TaxLineInput[];
  shipping: ShippingInput;
};

/**
 * Computes and stores a sandbox FL/NY sales tax estimate for one job or checkout order -- for
 * staff visibility and audit only. Runs every time regardless of whether a state is live, same
 * as the brief's "sandbox mode" idea, just without a separate mode flag: see sales-tax.ts's
 * isLiveForTaxDate() for the one place that decides whether an estimate is ever real money.
 * Never throws -- a tax estimate must never be the reason a checkout or job creation fails -- and
 * never touches a real invoice total, PDF, email, or payment amount. Returns null if the ship-to
 * isn't FL/NY, or if anything here fails (logged, not thrown).
 */
export async function recordTaxEstimate(input: EstimateInput): Promise<CalcResult | null> {
  try {
    const state = input.shipTo.state.trim().toUpperCase();
    if (!SALES_TAX_STATES.includes(state as SalesTaxState)) return null;

    const sql = await db();
    const [settings, policies, rates, ruleVersion] = await Promise.all([
      getSalesTaxStateSettings(),
      getSalesTaxShippingPolicies(),
      dbRateSource(),
      getRuleVersion(),
    ]);
    const setting = settings.find((s) => s.state === state);
    const policy = policies.find((p) => p.state === state);
    const exemption = await resolveExemption(input.customerId, state as SalesTaxState, input.taxDate);

    const calc = await calculateTax(
      {
        taxDate: input.taxDate,
        shipTo: input.shipTo,
        lines: input.lines,
        shipping: input.shipping,
        exemption,
        flCustomerCanAvoidShipping: policy?.customerCanAvoidShipping === "yes",
      },
      lookup,
      rates,
      ruleVersion,
    );

    const [estimateRow] = await sql`
      insert into tax_estimate (
        invoice_kind, invoice_id, state, mode_at_calculation, status, tax_date, ship_to_snapshot,
        jurisdiction, reporting_code, lookup_method, lookup_version, lookup_data_version, rate_version, rule_version,
        estimated_tax, flags, reason
      ) values (
        ${input.invoiceKind}, ${input.invoiceId}, ${state}, ${setting?.mode ?? "off"}, ${calc.status}, ${input.taxDate},
        ${sql.json(input.shipTo)}, ${calc.jurisdiction}, ${calc.reportingCode}, ${calc.lookupMethod}, ${calc.lookupVersion},
        ${calc.lookupDataVersion}, ${calc.rateVersion}, ${calc.ruleVersion}, ${calc.estimatedTax}, ${sql.json(calc.flags)}, ${calc.reason}
      ) returning id`;

    for (const l of calc.lines) {
      await sql`
        insert into tax_estimate_line
          (estimate_id, line_id, category, quantity, unit_price, discount, taxable_base, rate_applied, tax_before_rounding, rule_ids, flags)
        values (
          ${estimateRow.id}, ${l.lineId}, ${l.category}, ${l.quantity}, ${l.unitPrice}, ${l.discount}, ${l.taxableBase},
          ${l.rateApplied}, ${l.taxBeforeRounding}, ${sql.json(l.ruleIds)}, ${sql.json(l.flags)}
        )`;
    }

    return calc;
  } catch (error) {
    console.error("[tax-estimates] failed to record a sales tax estimate", error);
    return null;
  }
}

export type TaxEstimateSummary = {
  id: number;
  state: string;
  modeAtCalculation: string;
  status: string;
  jurisdiction: string | null;
  estimatedTax: number | null;
  flags: string[];
  reason: string;
  calculatedAt: string;
};

/** Latest estimate for one invoice (job id, checkout order id, etc.) -- for an admin-facing "sandbox tax estimate" display. */
export async function getLatestTaxEstimate(invoiceKind: string, invoiceId: string): Promise<TaxEstimateSummary | null> {
  const sql = await db();
  const [row] = await sql`
    select * from tax_estimate where invoice_kind = ${invoiceKind} and invoice_id = ${invoiceId}
    order by calculated_at desc limit 1`;
  if (!row) return null;
  return {
    id: Number(row.id),
    state: String(row.state),
    modeAtCalculation: String(row.mode_at_calculation),
    status: String(row.status),
    jurisdiction: row.jurisdiction == null ? null : String(row.jurisdiction),
    estimatedTax: row.estimated_tax == null ? null : Number(row.estimated_tax),
    flags: Array.isArray(row.flags) ? row.flags.map(String) : [],
    reason: String(row.reason ?? ""),
    calculatedAt: row.calculated_at instanceof Date ? row.calculated_at.toISOString() : String(row.calculated_at ?? ""),
  };
}
