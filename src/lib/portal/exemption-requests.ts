import crypto from "node:crypto";
import { db } from "./db";
import { PortalError } from "./http";
import { SALES_TAX_STATES, type SalesTaxState } from "./sales-tax";

/**
 * A staff-sent invite for a customer to self-upload their exemption certificate, no portal
 * login needed -- see /exemption-upload/[token]. Submitting never verifies the resulting
 * exemption on its own; a human still has to (same rule as a staff-uploaded certificate).
 */
export type ExemptionRequest = {
  id: number;
  customerId: number;
  customerName: string;
  token: string;
  state: SalesTaxState;
  status: "pending" | "submitted" | "canceled";
  sentBy: string;
  sentAt: string;
  submittedAt: string | null;
  exemptionId: number | null;
};

type Row = Record<string, unknown>;
const str = (v: unknown) => (v == null ? "" : String(v));
const tsStr = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);

function customerTitle(kind: unknown, companyName: unknown, firstName: unknown, lastName: unknown): string {
  if (str(kind) === "company") return str(companyName) || "Unnamed company";
  return [str(firstName), str(lastName)].filter(Boolean).join(" ") || "Unnamed customer";
}

function toRequest(r: Row): ExemptionRequest {
  return {
    id: Number(r.id),
    customerId: Number(r.customer_id),
    customerName: customerTitle(r.customer_kind, r.customer_company_name, r.customer_first_name, r.customer_last_name),
    token: str(r.token),
    state: str(r.state) as SalesTaxState,
    status: str(r.status) as ExemptionRequest["status"],
    sentBy: str(r.sent_by),
    sentAt: tsStr(r.sent_at) || "",
    submittedAt: tsStr(r.submitted_at),
    exemptionId: r.exemption_id == null ? null : Number(r.exemption_id),
  };
}

function requireState(value: string): SalesTaxState {
  const state = value.trim().toUpperCase();
  if (!SALES_TAX_STATES.includes(state as SalesTaxState)) {
    throw new PortalError("Exemption requests can only be sent for Florida and New York right now.");
  }
  return state as SalesTaxState;
}

/** Every certificate request staff have sent, newest first -- for the Sales Tax page's "Request Certificates" section. */
export async function listExemptionRequests(): Promise<ExemptionRequest[]> {
  const sql = await db();
  const rows = await sql`
    select r.*, c.kind as customer_kind, c.company_name as customer_company_name,
      c.first_name as customer_first_name, c.last_name as customer_last_name
    from customer_tax_exemption_requests r
    join customers c on c.id = r.customer_id
    order by r.sent_at desc`;
  return rows.map(toRequest);
}

/** Creates one request per customer -- the caller sends the email itself and reports any customer with no address on file. */
export async function createExemptionRequests(
  customerIds: number[],
  state: string,
  sentBy: string,
): Promise<ExemptionRequest[]> {
  const validState = requireState(state);
  const sql = await db();
  const created: ExemptionRequest[] = [];
  for (const customerId of customerIds) {
    const token = crypto.randomBytes(24).toString("base64url");
    const [row] = await sql`
      insert into customer_tax_exemption_requests (customer_id, token, state, sent_by)
      values (${customerId}, ${token}, ${validState}, ${sentBy})
      returning *`;
    const [full] = await sql`
      select r.*, c.kind as customer_kind, c.company_name as customer_company_name,
        c.first_name as customer_first_name, c.last_name as customer_last_name
      from customer_tax_exemption_requests r
      join customers c on c.id = r.customer_id
      where r.id = ${row.id}`;
    created.push(toRequest(full));
  }
  return created;
}

export async function cancelExemptionRequest(id: number): Promise<void> {
  const sql = await db();
  const [existing] = await sql`select status from customer_tax_exemption_requests where id = ${id}`;
  if (!existing) throw new PortalError("That request no longer exists.", 404);
  if (existing.status !== "pending") throw new PortalError("That request can't be canceled (it's already submitted).", 422);
  await sql`update customer_tax_exemption_requests set status = 'canceled', canceled_at = now() where id = ${id}`;
}

const EXPIRY_DAYS = 30;

export type ExemptionRequestForUpload = {
  id: number;
  customerId: number;
  customerName: string;
  state: SalesTaxState;
  status: ExemptionRequest["status"];
  expired: boolean;
};

/** Looks up a request by its public token for the upload page -- never throws, a bad/expired token is just "not found". */
export async function getExemptionRequestByToken(token: string): Promise<ExemptionRequestForUpload | null> {
  if (!token) return null;
  const sql = await db();
  const rows = await sql`
    select r.*, c.kind as customer_kind, c.company_name as customer_company_name,
      c.first_name as customer_first_name, c.last_name as customer_last_name
    from customer_tax_exemption_requests r
    join customers c on c.id = r.customer_id
    where r.token = ${token}`;
  if (!rows.length) return null;
  const r = toRequest(rows[0]);
  const ageMs = Date.now() - new Date(r.sentAt).getTime();
  const expired = r.status === "pending" && ageMs > EXPIRY_DAYS * 24 * 60 * 60 * 1000;
  return { id: r.id, customerId: r.customerId, customerName: r.customerName, state: r.state, status: r.status, expired };
}

export async function markExemptionRequestSubmitted(id: number, exemptionId: number): Promise<void> {
  const sql = await db();
  await sql`
    update customer_tax_exemption_requests set status = 'submitted', submitted_at = now(), exemption_id = ${exemptionId}
    where id = ${id}`;
}
