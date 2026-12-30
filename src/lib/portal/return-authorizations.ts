import { db } from "./db";
import { PortalError } from "./http";
import type { ReimbursementMethod, ReturnAuthorization, ReturnAuthorizationStatus } from "./types";

type Row = Record<string, unknown>;

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);
const num = (v: unknown) => Number(v) || 0;
const str = (v: unknown) => (v == null ? "" : String(v));

export const RETURN_AUTHORIZATION_STATUSES: ReturnAuthorizationStatus[] = ["open", "shipped", "completed", "cancelled"];
export const RETURN_AUTHORIZATION_STATUS_LABEL: Record<ReturnAuthorizationStatus, string> = {
  open: "Open",
  shipped: "Shipped",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const REIMBURSEMENT_METHODS: ReimbursementMethod[] = ["credit", "refund", "replacement", "other"];
export const REIMBURSEMENT_METHOD_LABEL: Record<ReimbursementMethod, string> = {
  credit: "Credit",
  refund: "Refund",
  replacement: "Replacement",
  other: "Other",
};

function toReturnAuthorization(r: Row): ReturnAuthorization {
  return {
    id: num(r.id),
    vendorId: r.vendor_id == null ? null : num(r.vendor_id),
    raNumber: str(r.ra_number),
    status: r.status as ReturnAuthorizationStatus,
    reimbursementMethod: r.reimbursement_method as ReimbursementMethod,
    notes: str(r.notes),
    trackingNumber: str(r.tracking_number),
    carrier: str(r.carrier),
    createdBy: str(r.created_by),
    createdAt: iso(r.created_at) || "",
    updatedAt: iso(r.updated_at) || "",
  };
}

export async function listReturnAuthorizations(): Promise<ReturnAuthorization[]> {
  const sql = await db();
  const rows = await sql`select * from return_authorizations order by created_at desc`;
  return rows.map(toReturnAuthorization);
}

export async function getReturnAuthorization(id: number): Promise<ReturnAuthorization | null> {
  const sql = await db();
  const [row] = await sql`select * from return_authorizations where id = ${id}`;
  return row ? toReturnAuthorization(row) : null;
}

export type ReturnAuthorizationInput = {
  vendorId: number | null;
  raNumber: string;
  status: ReturnAuthorizationStatus;
  reimbursementMethod: ReimbursementMethod;
  notes: string;
  trackingNumber: string;
  carrier: string;
};

function asFkError(error: unknown) {
  if ((error as { code?: string }).code !== "23503") return error;
  return new PortalError("Choose a valid vendor.", 400);
}

function requireReturnAuthorization(input: ReturnAuthorizationInput) {
  if (!input.vendorId) throw new PortalError("Choose a vendor for this return authorization.");
}

export async function createReturnAuthorization(input: ReturnAuthorizationInput, createdBy: string): Promise<number> {
  requireReturnAuthorization(input);
  const sql = await db();
  try {
    const [row] = await sql`
      insert into return_authorizations (vendor_id, ra_number, status, reimbursement_method, notes, tracking_number, carrier, created_by)
      values (
        ${input.vendorId}, ${input.raNumber}, ${input.status}, ${input.reimbursementMethod}, ${input.notes},
        ${input.trackingNumber}, ${input.carrier}, ${createdBy}
      )
      returning id`;
    return Number(row.id);
  } catch (error) {
    throw asFkError(error);
  }
}

export async function updateReturnAuthorization(id: number, input: ReturnAuthorizationInput): Promise<void> {
  requireReturnAuthorization(input);
  const sql = await db();
  try {
    const rows = await sql`
      update return_authorizations set
        vendor_id = ${input.vendorId}, ra_number = ${input.raNumber}, status = ${input.status},
        reimbursement_method = ${input.reimbursementMethod}, notes = ${input.notes},
        tracking_number = ${input.trackingNumber}, carrier = ${input.carrier}, updated_at = now()
      where id = ${id} returning id`;
    if (!rows.length) throw new PortalError("That return authorization no longer exists.", 404);
  } catch (error) {
    throw asFkError(error);
  }
}

export async function deleteReturnAuthorization(id: number): Promise<void> {
  const sql = await db();
  await sql`delete from return_authorizations where id = ${id}`;
}
