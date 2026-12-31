/**
 * Economic nexus thresholds for sales tax -- the dollar (and, in some states, transaction-count)
 * amount of sales into a state that obligates a remote seller to register and collect there, even
 * with no physical presence. Compiled from public multi-state nexus guides as of early 2026;
 * states change these from time to time, so re-verify against the state's own revenue department
 * before relying on this to register (or not) anywhere new -- this is a monitoring tool, not a
 * filing authority.
 */
export type NexusThreshold = {
  state: string;
  name: string;
  /** Revenue threshold in dollars, or null for a state with no sales tax at all. */
  revenueThreshold: number | null;
  /** Transaction-count threshold, or null where the state has none (most have dropped theirs). */
  transactionThreshold: number | null;
  /** When both a revenue and a transaction threshold exist: "either" (either one alone triggers nexus) or "both" (both must be exceeded). Irrelevant when transactionThreshold is null. */
  combine: "either" | "both";
  /** Measurement window the threshold is evaluated over. */
  period: string;
  /** True for states with no general sales tax to have nexus over. */
  noSalesTax: boolean;
  notes?: string;
};

export const NEXUS_THRESHOLDS: Record<string, NexusThreshold> = {
  AL: { state: "AL", name: "Alabama", revenueThreshold: 250_000, transactionThreshold: null, combine: "either", period: "Previous calendar year", noSalesTax: false },
  AK: { state: "AK", name: "Alaska", revenueThreshold: 100_000, transactionThreshold: 200, combine: "either", period: "Current or previous calendar year", noSalesTax: true, notes: "No statewide sales tax; local jurisdictions use this threshold via the Alaska Remote Seller Sales Tax Commission." },
  AZ: { state: "AZ", name: "Arizona", revenueThreshold: 100_000, transactionThreshold: null, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  AR: { state: "AR", name: "Arkansas", revenueThreshold: 100_000, transactionThreshold: 200, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  CA: { state: "CA", name: "California", revenueThreshold: 500_000, transactionThreshold: null, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  CO: { state: "CO", name: "Colorado", revenueThreshold: 100_000, transactionThreshold: null, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  CT: { state: "CT", name: "Connecticut", revenueThreshold: 100_000, transactionThreshold: 200, combine: "both", period: "Trailing 12 months", noSalesTax: false },
  DE: { state: "DE", name: "Delaware", revenueThreshold: null, transactionThreshold: null, combine: "either", period: "", noSalesTax: true },
  FL: { state: "FL", name: "Florida", revenueThreshold: 100_000, transactionThreshold: null, combine: "either", period: "Previous calendar year", noSalesTax: false },
  GA: { state: "GA", name: "Georgia", revenueThreshold: 100_000, transactionThreshold: 200, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  HI: { state: "HI", name: "Hawaii", revenueThreshold: 100_000, transactionThreshold: 200, combine: "either", period: "Current or previous calendar year", noSalesTax: false, notes: "General excise tax, not a sales tax, but functions the same way for remote sellers." },
  ID: { state: "ID", name: "Idaho", revenueThreshold: 100_000, transactionThreshold: null, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  IL: { state: "IL", name: "Illinois", revenueThreshold: 100_000, transactionThreshold: null, combine: "either", period: "Trailing 12 months", noSalesTax: false, notes: "Dropped its 200-transaction test effective January 1, 2026." },
  IN: { state: "IN", name: "Indiana", revenueThreshold: 100_000, transactionThreshold: null, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  IA: { state: "IA", name: "Iowa", revenueThreshold: 100_000, transactionThreshold: null, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  KS: { state: "KS", name: "Kansas", revenueThreshold: 100_000, transactionThreshold: null, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  KY: { state: "KY", name: "Kentucky", revenueThreshold: 100_000, transactionThreshold: 200, combine: "either", period: "Current or previous calendar year", noSalesTax: false, notes: "The 200-transaction test is scheduled to drop August 1, 2026." },
  LA: { state: "LA", name: "Louisiana", revenueThreshold: 100_000, transactionThreshold: null, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  ME: { state: "ME", name: "Maine", revenueThreshold: 100_000, transactionThreshold: null, combine: "either", period: "Previous calendar year", noSalesTax: false },
  MD: { state: "MD", name: "Maryland", revenueThreshold: 100_000, transactionThreshold: 200, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  MA: { state: "MA", name: "Massachusetts", revenueThreshold: 100_000, transactionThreshold: null, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  MI: { state: "MI", name: "Michigan", revenueThreshold: 100_000, transactionThreshold: 200, combine: "either", period: "Previous calendar year", noSalesTax: false },
  MN: { state: "MN", name: "Minnesota", revenueThreshold: 100_000, transactionThreshold: null, combine: "either", period: "Trailing 12 months", noSalesTax: false },
  MS: { state: "MS", name: "Mississippi", revenueThreshold: 250_000, transactionThreshold: null, combine: "either", period: "Trailing 12 months", noSalesTax: false },
  MO: { state: "MO", name: "Missouri", revenueThreshold: 100_000, transactionThreshold: null, combine: "either", period: "Previous 12 months", noSalesTax: false },
  MT: { state: "MT", name: "Montana", revenueThreshold: null, transactionThreshold: null, combine: "either", period: "", noSalesTax: true },
  NE: { state: "NE", name: "Nebraska", revenueThreshold: 100_000, transactionThreshold: null, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  NV: { state: "NV", name: "Nevada", revenueThreshold: 100_000, transactionThreshold: 200, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  NH: { state: "NH", name: "New Hampshire", revenueThreshold: null, transactionThreshold: null, combine: "either", period: "", noSalesTax: true },
  NJ: { state: "NJ", name: "New Jersey", revenueThreshold: 100_000, transactionThreshold: 200, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  NM: { state: "NM", name: "New Mexico", revenueThreshold: 100_000, transactionThreshold: null, combine: "either", period: "Previous calendar year", noSalesTax: false },
  NY: { state: "NY", name: "New York", revenueThreshold: 500_000, transactionThreshold: 100, combine: "both", period: "Trailing 4 sales-tax quarters", noSalesTax: false },
  NC: { state: "NC", name: "North Carolina", revenueThreshold: 100_000, transactionThreshold: null, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  ND: { state: "ND", name: "North Dakota", revenueThreshold: 100_000, transactionThreshold: null, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  OH: { state: "OH", name: "Ohio", revenueThreshold: 100_000, transactionThreshold: 200, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  OK: { state: "OK", name: "Oklahoma", revenueThreshold: 100_000, transactionThreshold: null, combine: "either", period: "Previous 12 months", noSalesTax: false },
  OR: { state: "OR", name: "Oregon", revenueThreshold: null, transactionThreshold: null, combine: "either", period: "", noSalesTax: true },
  PA: { state: "PA", name: "Pennsylvania", revenueThreshold: 100_000, transactionThreshold: null, combine: "either", period: "Previous 12 months", noSalesTax: false },
  RI: { state: "RI", name: "Rhode Island", revenueThreshold: 100_000, transactionThreshold: 200, combine: "either", period: "Previous calendar year", noSalesTax: false },
  SC: { state: "SC", name: "South Carolina", revenueThreshold: 100_000, transactionThreshold: null, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  SD: { state: "SD", name: "South Dakota", revenueThreshold: 100_000, transactionThreshold: null, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  TN: { state: "TN", name: "Tennessee", revenueThreshold: 100_000, transactionThreshold: null, combine: "either", period: "Previous 12 months", noSalesTax: false },
  TX: { state: "TX", name: "Texas", revenueThreshold: 500_000, transactionThreshold: null, combine: "either", period: "Trailing 12 months", noSalesTax: false },
  UT: { state: "UT", name: "Utah", revenueThreshold: 100_000, transactionThreshold: 200, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  VT: { state: "VT", name: "Vermont", revenueThreshold: 100_000, transactionThreshold: 200, combine: "either", period: "Previous 12 months", noSalesTax: false },
  VA: { state: "VA", name: "Virginia", revenueThreshold: 100_000, transactionThreshold: 200, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  WA: { state: "WA", name: "Washington", revenueThreshold: 100_000, transactionThreshold: null, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  WV: { state: "WV", name: "West Virginia", revenueThreshold: 100_000, transactionThreshold: 200, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  WI: { state: "WI", name: "Wisconsin", revenueThreshold: 100_000, transactionThreshold: null, combine: "either", period: "Previous calendar year", noSalesTax: false },
  WY: { state: "WY", name: "Wyoming", revenueThreshold: 100_000, transactionThreshold: 200, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
  DC: { state: "DC", name: "District of Columbia", revenueThreshold: 100_000, transactionThreshold: 200, combine: "either", period: "Current or previous calendar year", noSalesTax: false },
};
