import { recordAudit } from "./audit";
import { db } from "./db";
import { PortalError } from "./http";

export { TAX_CATEGORIES, normalizeTaxCategory } from "./tax-categories";

export type SalesTaxState = "FL" | "NY";
export const SALES_TAX_STATES: SalesTaxState[] = ["FL", "NY"];
export type SalesTaxMode = "off" | "live";

export type SalesTaxStateSetting = {
  state: SalesTaxState;
  mode: SalesTaxMode;
  registrationNumber: string;
  registrationEffectiveDate: string | null;
  switchedBy: string | null;
  switchedAt: string | null;
};

export type SalesTaxModeChange = {
  id: number;
  state: SalesTaxState;
  oldMode: SalesTaxMode;
  newMode: SalesTaxMode;
  registrationNumber: string;
  registrationEffectiveDate: string | null;
  changedBy: string;
  changedAt: string;
  reason: string;
};

type Row = Record<string, unknown>;
const str = (v: unknown) => (v == null ? "" : String(v));
const dateStr = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null);
const tsStr = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);

function toSetting(r: Row): SalesTaxStateSetting {
  return {
    state: str(r.state) as SalesTaxState,
    mode: str(r.mode) === "live" ? "live" : "off",
    registrationNumber: str(r.registration_number),
    registrationEffectiveDate: dateStr(r.registration_effective_date),
    switchedBy: r.switched_by == null ? null : str(r.switched_by),
    switchedAt: tsStr(r.switched_at),
  };
}

export async function getSalesTaxStateSettings(): Promise<SalesTaxStateSetting[]> {
  const sql = await db();
  const rows = await sql`select * from sales_tax_state_setting order by state`;
  return rows.map(toSetting);
}

/**
 * Flips a state's mode. Going live requires a registration number and effective date to already be
 * on file (or supplied in the same call) -- matches the brief's "going live requires a registration
 * number, an effective date, and a manual switch by an admin", all three logged together.
 */
export async function setSalesTaxMode(
  state: SalesTaxState,
  input: { mode: SalesTaxMode; registrationNumber?: string; registrationEffectiveDate?: string | null; reason?: string },
  changedBy: string,
): Promise<SalesTaxStateSetting> {
  const sql = await db();
  const [existing] = await sql`select * from sales_tax_state_setting where state = ${state}`;
  if (!existing) throw new PortalError("Unknown state.", 404);
  const current = toSetting(existing);

  const registrationNumber = (input.registrationNumber ?? current.registrationNumber).trim().slice(0, 80);
  const registrationEffectiveDate = input.registrationEffectiveDate !== undefined
    ? input.registrationEffectiveDate
    : current.registrationEffectiveDate;

  if (input.mode === "live" && (!registrationNumber || !registrationEffectiveDate)) {
    throw new PortalError("Going live needs a registration number and an effective date on file first.");
  }

  const [row] = await sql`
    update sales_tax_state_setting
    set mode = ${input.mode}, registration_number = ${registrationNumber},
      registration_effective_date = ${registrationEffectiveDate}, switched_by = ${changedBy}, switched_at = now(),
      updated_at = now()
    where state = ${state}
    returning *`;

  await sql`
    insert into sales_tax_mode_change_log (state, old_mode, new_mode, registration_number, registration_effective_date, changed_by, reason)
    values (${state}, ${current.mode}, ${input.mode}, ${registrationNumber}, ${registrationEffectiveDate}, ${changedBy}, ${input.reason || ""})`;

  if (current.mode !== input.mode) {
    await recordAudit(changedBy, "sales_tax.mode_change", `Switched ${state} sales tax to ${input.mode}${input.reason ? ` (${input.reason})` : ""}`, { state, oldMode: current.mode, newMode: input.mode });
  }

  return toSetting(row);
}

/** Saves the registration number/effective date without changing mode -- lets staff get the paperwork on file before anyone decides to flip the switch. */
export async function setSalesTaxRegistration(
  state: SalesTaxState,
  input: { registrationNumber: string; registrationEffectiveDate: string | null },
  changedBy: string,
): Promise<SalesTaxStateSetting> {
  const sql = await db();
  const [row] = await sql`
    update sales_tax_state_setting
    set registration_number = ${input.registrationNumber.trim().slice(0, 80)},
      registration_effective_date = ${input.registrationEffectiveDate}, updated_at = now()
    where state = ${state}
    returning *`;
  if (!row) throw new PortalError("Unknown state.", 404);
  // Not a mode change, but still worth a record of who entered what, when -- reuses the same log with old_mode = new_mode.
  const current = toSetting(row);
  await sql`
    insert into sales_tax_mode_change_log (state, old_mode, new_mode, registration_number, registration_effective_date, changed_by, reason)
    values (${state}, ${current.mode}, ${current.mode}, ${current.registrationNumber}, ${current.registrationEffectiveDate}, ${changedBy}, 'Registration info updated')`;
  return current;
}

export async function listSalesTaxModeChanges(state?: SalesTaxState): Promise<SalesTaxModeChange[]> {
  const sql = await db();
  const rows = state
    ? await sql`select * from sales_tax_mode_change_log where state = ${state} order by changed_at desc limit 100`
    : await sql`select * from sales_tax_mode_change_log order by changed_at desc limit 100`;
  return rows.map((r) => ({
    id: Number(r.id),
    state: str(r.state) as SalesTaxState,
    oldMode: str(r.old_mode) as SalesTaxMode,
    newMode: str(r.new_mode) as SalesTaxMode,
    registrationNumber: str(r.registration_number),
    registrationEffectiveDate: dateStr(r.registration_effective_date),
    changedBy: str(r.changed_by),
    changedAt: tsStr(r.changed_at) || "",
    reason: str(r.reason),
  }));
}

/** FL-SHIP-01: can a customer avoid FL's shipping charge (e.g. in-store pickup is offered)? "unknown" is the honest default until Jake says otherwise -- the calculation engine treats "unknown" like "no" and flags it, never guessing "yes". */
export type ShippingAvoidable = "yes" | "no" | "unknown";

export type SalesTaxShippingPolicy = {
  state: SalesTaxState;
  customerCanAvoidShipping: ShippingAvoidable;
  updatedBy: string | null;
  updatedAt: string | null;
};

export async function getSalesTaxShippingPolicies(): Promise<SalesTaxShippingPolicy[]> {
  const sql = await db();
  const rows = await sql`select * from sales_tax_shipping_policy order by state`;
  return rows.map((r: Row) => ({
    state: str(r.state) as SalesTaxState,
    customerCanAvoidShipping: (str(r.customer_can_avoid_shipping) || "unknown") as ShippingAvoidable,
    updatedBy: r.updated_by == null ? null : str(r.updated_by),
    updatedAt: tsStr(r.updated_at),
  }));
}

export async function setSalesTaxShippingPolicy(
  state: SalesTaxState,
  customerCanAvoidShipping: ShippingAvoidable,
  updatedBy: string,
): Promise<SalesTaxShippingPolicy> {
  const sql = await db();
  const [row] = await sql`
    update sales_tax_shipping_policy
    set customer_can_avoid_shipping = ${customerCanAvoidShipping}, updated_by = ${updatedBy}, updated_at = now()
    where state = ${state}
    returning *`;
  if (!row) throw new PortalError("Unknown state.", 404);
  return {
    state: str(row.state) as SalesTaxState,
    customerCanAvoidShipping: (str(row.customer_can_avoid_shipping) || "unknown") as ShippingAvoidable,
    updatedBy: row.updated_by == null ? null : str(row.updated_by),
    updatedAt: tsStr(row.updated_at),
  };
}

/** True once a state is both switched to "live" and the tax date is on/after its registration's effective date -- the only time an estimate may be charged as real tax rather than just recorded for audit. */
export function isLiveForTaxDate(setting: SalesTaxStateSetting, taxDate: string): boolean {
  return setting.mode === "live" && !!setting.registrationEffectiveDate && taxDate >= setting.registrationEffectiveDate;
}
