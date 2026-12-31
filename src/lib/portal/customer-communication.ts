import { db } from "./db";
import type { CustomerEmailLogEntry } from "./types";

type Row = Record<string, unknown>;
const str = (v: unknown) => (v == null ? "" : String(v));
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);

function toEntry(r: Row): CustomerEmailLogEntry {
  return {
    id: Number(r.id),
    jobId: r.job_id == null ? null : Number(r.job_id),
    kind: str(r.kind),
    toEmail: str(r.to_email),
    subject: str(r.subject),
    bodyHtml: str(r.body_html),
    status: str(r.status) === "failed" ? "failed" : "sent",
    error: str(r.error),
    createdAt: iso(r.created_at) || "",
  };
}

/**
 * Records one email sent (or attempted) to a customer, for the Communication
 * tab's trail. Never throws -- a logging failure must never be mistaken for,
 * or mask, the real send's own success or failure.
 */
export async function logCustomerEmail(input: {
  customerId: number;
  jobId?: number | null;
  kind: string;
  toEmail: string;
  subject: string;
  bodyHtml: string;
  status: "sent" | "failed";
  error?: string;
}): Promise<void> {
  try {
    const sql = await db();
    await sql`
      insert into customer_email_log (customer_id, job_id, kind, to_email, subject, body_html, status, error)
      values (
        ${input.customerId}, ${input.jobId ?? null}, ${input.kind}, ${input.toEmail}, ${input.subject},
        ${input.bodyHtml}, ${input.status}, ${input.error || ""}
      )`;
  } catch (error) {
    console.error("[customer-communication] failed to log an email", error);
  }
}

export async function listCustomerEmails(customerId: number): Promise<CustomerEmailLogEntry[]> {
  const sql = await db();
  const rows = await sql`
    select * from customer_email_log where customer_id = ${customerId} order by created_at desc limit 500`;
  return rows.map(toEntry);
}
