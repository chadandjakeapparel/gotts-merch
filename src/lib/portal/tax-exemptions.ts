import { db } from "./db";
import { PortalError } from "./http";
import { SALES_TAX_STATES, type SalesTaxState } from "./sales-tax";

/**
 * A customer's claimed sales tax exemption for one state (e.g. a resale certificate or a
 * tax-exempt organization letter). Uploading a certificate never reduces tax on its own --
 * only a staff "verified" mark does (see verifyCustomerTaxExemption), matching how Avalara's
 * CertCapture OCR-reads a certificate but still routes it to a human before trusting it.
 */
export type CustomerTaxExemption = {
  id: number;
  customerId: number;
  state: SalesTaxState;
  certificateType: string;
  certificateNumber: string;
  validFrom: string | null;
  validTo: string | null;
  documentUrl: string;
  documentName: string;
  verifiedBy: string | null;
  verifiedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

export type CustomerTaxExemptionInput = {
  state: string;
  certificateType: string;
  certificateNumber: string;
  validFrom: string | null;
  validTo: string | null;
};

type Row = Record<string, unknown>;
const str = (v: unknown) => (v == null ? "" : String(v));
const dateStr = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null);
const tsStr = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);

function toExemption(r: Row): CustomerTaxExemption {
  return {
    id: Number(r.id),
    customerId: Number(r.customer_id),
    state: str(r.state) as SalesTaxState,
    certificateType: str(r.certificate_type),
    certificateNumber: str(r.certificate_number),
    validFrom: dateStr(r.valid_from),
    validTo: dateStr(r.valid_to),
    documentUrl: str(r.document_url),
    documentName: str(r.document_name),
    verifiedBy: r.verified_by == null ? null : str(r.verified_by),
    verifiedAt: tsStr(r.verified_at),
    createdBy: str(r.created_by),
    createdAt: tsStr(r.created_at) || "",
    updatedAt: tsStr(r.updated_at) || "",
  };
}

function requireState(value: string): SalesTaxState {
  const state = value.trim().toUpperCase();
  if (!SALES_TAX_STATES.includes(state as SalesTaxState)) {
    throw new PortalError("Exemptions can only be tracked for Florida and New York right now.");
  }
  return state as SalesTaxState;
}

export async function listCustomerTaxExemptions(customerId: number): Promise<CustomerTaxExemption[]> {
  const sql = await db();
  const rows = await sql`
    select * from customer_tax_exemptions where customer_id = ${customerId} order by created_at desc`;
  return rows.map(toExemption);
}

/** One customer's claimed exemption, plus enough about that customer to show it in a cross-customer list without a second lookup. */
export type CustomerTaxExemptionWithCustomer = CustomerTaxExemption & {
  customerName: string;
  customerActive: boolean;
};

function customerTitle(kind: unknown, companyName: unknown, firstName: unknown, lastName: unknown): string {
  if (str(kind) === "company") return str(companyName) || "Unnamed company";
  return [str(firstName), str(lastName)].filter(Boolean).join(" ") || "Unnamed customer";
}

/**
 * Every customer's exemption claims in one place -- the master list for the Sales Tax admin
 * page's "Tax Exemption Certificates" section, so staff don't have to open each customer
 * individually to see what's expiring or still unverified.
 */
export async function listAllTaxExemptions(): Promise<CustomerTaxExemptionWithCustomer[]> {
  const sql = await db();
  const rows = await sql`
    select e.*, c.kind as customer_kind, c.company_name as customer_company_name,
      c.first_name as customer_first_name, c.last_name as customer_last_name, c.active as customer_active
    from customer_tax_exemptions e
    join customers c on c.id = e.customer_id
    order by (e.valid_to is null), e.valid_to, e.created_at desc`;
  return rows.map((r: Row) => ({
    ...toExemption(r),
    customerName: customerTitle(r.customer_kind, r.customer_company_name, r.customer_first_name, r.customer_last_name),
    customerActive: Boolean(r.customer_active),
  }));
}

export async function createCustomerTaxExemption(
  customerId: number,
  input: CustomerTaxExemptionInput & { documentUrl: string; documentName: string },
  createdBy: string,
): Promise<CustomerTaxExemption> {
  const state = requireState(input.state);
  const certificateType = input.certificateType.trim().slice(0, 120);
  const certificateNumber = input.certificateNumber.trim().slice(0, 120);
  if (!certificateType && !certificateNumber && !input.documentUrl) {
    throw new PortalError("Give a certificate type, number, or upload the certificate itself.");
  }
  const sql = await db();
  const [row] = await sql`
    insert into customer_tax_exemptions
      (customer_id, state, certificate_type, certificate_number, valid_from, valid_to, document_url, document_name, created_by)
    values (
      ${customerId}, ${state}, ${certificateType}, ${certificateNumber},
      ${input.validFrom}, ${input.validTo}, ${input.documentUrl}, ${input.documentName}, ${createdBy}
    )
    returning *`;
  return toExemption(row);
}

async function requireExemption(customerId: number, exemptionId: number): Promise<Row> {
  const sql = await db();
  const [row] = await sql`
    select * from customer_tax_exemptions where id = ${exemptionId} and customer_id = ${customerId}`;
  if (!row) throw new PortalError("That exemption record no longer exists.", 404);
  return row;
}

/** Edits the claim's details -- re-uploading a replacement certificate clears any prior verification, since a human hasn't looked at the new file yet. */
export async function updateCustomerTaxExemption(
  customerId: number,
  exemptionId: number,
  input: CustomerTaxExemptionInput & { documentUrl?: string; documentName?: string },
): Promise<CustomerTaxExemption> {
  const existing = await requireExemption(customerId, exemptionId);
  const state = requireState(input.state);
  const certificateType = input.certificateType.trim().slice(0, 120);
  const certificateNumber = input.certificateNumber.trim().slice(0, 120);
  const documentUrl = input.documentUrl ?? str(existing.document_url);
  const documentName = input.documentName ?? str(existing.document_name);
  const replacedFile = input.documentUrl !== undefined && input.documentUrl !== str(existing.document_url);
  const prior = toExemption(existing);
  const sql = await db();
  const [row] = await sql`
    update customer_tax_exemptions set
      state = ${state}, certificate_type = ${certificateType}, certificate_number = ${certificateNumber},
      valid_from = ${input.validFrom}, valid_to = ${input.validTo},
      document_url = ${documentUrl}, document_name = ${documentName},
      verified_by = ${replacedFile ? null : prior.verifiedBy},
      verified_at = ${replacedFile ? null : prior.verifiedAt},
      updated_at = now()
    where id = ${exemptionId}
    returning *`;
  return toExemption(row);
}

export async function verifyCustomerTaxExemption(
  customerId: number,
  exemptionId: number,
  verifiedBy: string,
): Promise<CustomerTaxExemption> {
  await requireExemption(customerId, exemptionId);
  const sql = await db();
  const [row] = await sql`
    update customer_tax_exemptions set verified_by = ${verifiedBy}, verified_at = now(), updated_at = now()
    where id = ${exemptionId}
    returning *`;
  return toExemption(row);
}

export async function unverifyCustomerTaxExemption(customerId: number, exemptionId: number): Promise<CustomerTaxExemption> {
  await requireExemption(customerId, exemptionId);
  const sql = await db();
  const [row] = await sql`
    update customer_tax_exemptions set verified_by = null, verified_at = null, updated_at = now()
    where id = ${exemptionId}
    returning *`;
  return toExemption(row);
}

export async function deleteCustomerTaxExemption(customerId: number, exemptionId: number): Promise<void> {
  await requireExemption(customerId, exemptionId);
  const sql = await db();
  await sql`delete from customer_tax_exemptions where id = ${exemptionId}`;
}

/**
 * Resolves whether a customer is exempt for one state on a given tax date -- for the calculation
 * engine's ExemptionCheck input. Only a verified, date-valid, matching-state exemption counts;
 * anything else (unverified, wrong state, expired) is "not exempt" rather than guessed exempt.
 */
export async function resolveExemption(
  customerId: number | null,
  state: SalesTaxState,
  taxDate: string,
): Promise<{ valid: boolean; flag?: string } | null> {
  if (!customerId) return null;
  const sql = await db();
  const rows = await sql`select * from customer_tax_exemptions where customer_id = ${customerId} and state = ${state}`;
  if (!rows.length) return null;
  const valid = rows.find((r: Row) => {
    if (!r.verified_by) return false;
    const from = dateStr(r.valid_from);
    const to = dateStr(r.valid_to);
    if (from && taxDate < from) return false;
    if (to && taxDate > to) return false;
    return true;
  });
  if (valid) return { valid: true };
  const unverified = rows.some((r: Row) => !r.verified_by);
  return { valid: false, flag: unverified ? "customer claims exemption; certificate not yet verified by staff" : "customer's exemption on file has expired or is not yet valid" };
}
