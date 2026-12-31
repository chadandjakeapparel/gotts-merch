import { listCustomers } from "./customers";
import { isBlankAddress, jobTotals, listJobs } from "./jobs";
import { NEXUS_THRESHOLDS } from "./nexus-thresholds";
import type { Address } from "./types";

export type NexusStatus = "exceeded" | "approaching" | "ok" | "no_tax";

export type NexusStateTotal = {
  state: string;
  name: string;
  /** Pre-tax sales shipped to this state, current calendar year to date. */
  revenueYtd: number;
  /** Count of invoiced jobs shipped to this state, current calendar year to date. */
  transactionCount: number;
  revenueThreshold: number | null;
  transactionThreshold: number | null;
  /** Share of the governing threshold used up, 0-1+ (revenue share, or the higher of revenue/transaction share when both apply). Null for no-sales-tax states. */
  pctOfThreshold: number | null;
  status: NexusStatus;
  period: string;
  notes?: string;
};

const APPROACHING_AT = 0.8;

function thresholdStatus(revenueYtd: number, transactionCount: number, revenueThreshold: number | null, transactionThreshold: number | null, combine: "either" | "both"): { pct: number | null; status: NexusStatus } {
  if (revenueThreshold == null) return { pct: null, status: "no_tax" };
  const revenuePct = revenueYtd / revenueThreshold;
  const transactionPct = transactionThreshold ? transactionCount / transactionThreshold : null;

  const exceeded =
    transactionPct == null
      ? revenuePct >= 1
      : combine === "both"
        ? revenuePct >= 1 && transactionPct >= 1
        : revenuePct >= 1 || transactionPct >= 1;

  const pct = transactionPct == null ? revenuePct : combine === "both" ? Math.min(revenuePct, transactionPct) : Math.max(revenuePct, transactionPct);

  return { pct, status: exceeded ? "exceeded" : pct >= APPROACHING_AT ? "approaching" : "ok" };
}

/** This job's actual ship-to state -- its own ship-to address, or the customer's shipping address when the job's is blank (same fallback the tax engine and invoice PDF use). */
function shipToState(shipToAddress: Address, customerShippingAddress: Address): string {
  const address = isBlankAddress(shipToAddress) ? customerShippingAddress : shipToAddress;
  return (address.state || "").toUpperCase();
}

/**
 * Each state's economic-nexus exposure, computed fresh from every invoiced job (same
 * precondition listInvoiceLedger uses: a customer, billable line items, total > 0) grouped by
 * ship-to state for the current calendar year -- so it always reflects today's data with nothing
 * to keep in sync. Revenue counted is pre-tax (sales tax collected isn't the seller's own revenue).
 */
export async function listNexusTotals(): Promise<NexusStateTotal[]> {
  const [jobs, customers] = await Promise.all([listJobs(), listCustomers()]);
  const customerById = new Map(customers.map((c) => [c.id, c]));
  const yearStart = `${new Date().getFullYear()}-01-01`;

  const revenueByState = new Map<string, number>();
  const countByState = new Map<string, number>();
  for (const job of jobs) {
    if (!job.customerId || !job.lineItems.length) continue;
    if (job.createdAt.slice(0, 10) < yearStart) continue;
    const customer = customerById.get(job.customerId);
    if (!customer) continue;
    const { subtotal, tax } = jobTotals(job);
    if (subtotal + tax <= 0) continue;

    const state = shipToState(job.shipToAddress, customer.shippingAddress);
    if (!state) continue;
    revenueByState.set(state, (revenueByState.get(state) || 0) + subtotal);
    countByState.set(state, (countByState.get(state) || 0) + 1);
  }

  return Object.values(NEXUS_THRESHOLDS)
    .map((t) => {
      const revenueYtd = revenueByState.get(t.state) || 0;
      const transactionCount = countByState.get(t.state) || 0;
      const { pct, status } = thresholdStatus(revenueYtd, transactionCount, t.revenueThreshold, t.transactionThreshold, t.combine);
      return {
        state: t.state,
        name: t.name,
        revenueYtd,
        transactionCount,
        revenueThreshold: t.revenueThreshold,
        transactionThreshold: t.transactionThreshold,
        pctOfThreshold: pct,
        status,
        period: t.period,
        notes: t.notes,
      };
    })
    .sort((a, b) => (b.pctOfThreshold ?? -1) - (a.pctOfThreshold ?? -1));
}
