import { randomBytes } from "node:crypto";
import type Stripe from "stripe";
import { logCustomerEmail } from "./customer-communication";
import { getCustomer } from "./customers";
import { db } from "./db";
import { sendEmail, wrapEmailHtml } from "./email";
import { fillSubject, fillTemplate, getEmailTemplate } from "./email-settings";
import { deleteFolderFile, findOrCreateFolder, toFile } from "./files";
import { PortalError } from "./http";
import { createPaypalInvoice } from "./paypal";
import { getPaymentProcessorSettings, resolveProvider } from "./payment-settings";
import { carrierTrackingUrl } from "./shipping";
import { stripeClient } from "./stripe";
import { getSalesTaxStateSettings, isLiveForTaxDate, normalizeTaxCategory, SALES_TAX_STATES, type SalesTaxState } from "./sales-tax";
import { recordTaxEstimate } from "./tax-estimates";
import type {
  Address,
  Customer,
  FolderFile,
  Job,
  JobActivity,
  JobLineItem,
  JobPayment,
  JobPaymentOverride,
  JobPaymentProvider,
  JobPaymentStatus,
  JobShipment,
  JobStatus,
} from "./types";

type Row = Record<string, unknown>;

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);
const num = (v: unknown) => Number(v) || 0;
const str = (v: unknown) => (v == null ? "" : String(v));
const isoDate = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : "");

/** Records a job-related customer email for the Communication tab's trail -- a no-op when the job has no linked customer. */
function logJobEmail(
  job: { id: number; customerId: number | null },
  kind: string,
  toEmail: string,
  subject: string,
  bodyHtml: string,
  status: "sent" | "failed",
  error?: string,
) {
  if (job.customerId == null) return Promise.resolve();
  return logCustomerEmail({ customerId: job.customerId, jobId: job.id, kind, toEmail, subject, bodyHtml, status, error });
}

export const JOB_STATUSES: JobStatus[] = ["pending", "in_production", "ready", "delivered"];
export const JOB_STATUS_LABEL: Record<JobStatus, string> = {
  pending: "Pending",
  in_production: "In Production",
  ready: "Ready to Ship/Pickup",
  delivered: "Delivered",
};

export function parseJobStatus(value: unknown): JobStatus {
  const s = String(value ?? "");
  if ((JOB_STATUSES as string[]).includes(s)) return s as JobStatus;
  throw new PortalError("That isn't a stage this board uses.");
}

/** Parses a payment-override value from request input -- anything other than "paid"/"not_paid" clears the override. */
export function parseJobPaymentOverride(value: unknown): JobPaymentOverride {
  return value === "paid" || value === "not_paid" ? value : null;
}

function toActivity(r: Row): JobActivity {
  return {
    id: num(r.id),
    kind: r.kind as JobActivity["kind"],
    body: str(r.body),
    createdBy: str(r.created_by),
    createdAt: iso(r.created_at) || "",
  };
}

function toLineItem(r: Row): JobLineItem {
  return {
    id: num(r.id),
    itemName: str(r.item_name),
    description: str(r.description),
    color: str(r.color),
    size: str(r.size),
    quantity: num(r.quantity),
    unitPrice: num(r.unit_price),
    taxable: Boolean(r.taxable),
    taxCategory: str(r.tax_category),
  };
}

function toShipToAddress(r: Row): Address {
  return {
    name: str(r.ship_to_name),
    line1: str(r.ship_to_line1),
    line2: str(r.ship_to_line2),
    city: str(r.ship_to_city),
    state: str(r.ship_to_state),
    zip: str(r.ship_to_zip),
    country: str(r.ship_to_country) || "US",
  };
}

/** True if every field on a ship-to address is blank -- the "use the customer's address instead" signal. */
export function isBlankAddress(a: Address): boolean {
  return !a.name && !a.line1 && !a.line2 && !a.city && !a.state && !a.zip;
}

function toPayment(r: Row): JobPayment {
  return {
    id: num(r.id),
    provider: (r.provider as JobPayment["provider"]) || "stripe",
    status: r.status as JobPayment["status"],
    amount: num(r.amount),
    checkoutUrl: str(r.checkout_url),
    createdBy: str(r.created_by),
    createdAt: iso(r.created_at) || "",
    paidAt: iso(r.paid_at),
  };
}

function toShipment(r: Row): JobShipment {
  return {
    id: num(r.id),
    trackingNumber: str(r.tracking_number),
    carrier: str(r.carrier),
    createdBy: str(r.created_by),
    createdAt: iso(r.created_at) || "",
  };
}

function toJobTaxEstimate(r: Row | undefined): Job["taxEstimate"] {
  if (!r) return null;
  return {
    state: str(r.state),
    status: str(r.status),
    jurisdiction: r.jurisdiction == null ? null : str(r.jurisdiction),
    estimatedTax: r.estimated_tax == null ? null : Number(r.estimated_tax),
    flags: Array.isArray(r.flags) ? r.flags.map(String) : [],
    reason: str(r.reason),
    calculatedAt: iso(r.calculated_at) || "",
  };
}

function toJob(
  r: Row,
  activities: JobActivity[],
  files: FolderFile[],
  lineItems: JobLineItem[],
  payments: JobPayment[],
  shipments: JobShipment[],
  taxEstimate: Job["taxEstimate"] = null,
  artFileCount = 0,
): Job {
  return {
    id: num(r.id),
    customerId: r.customer_id == null ? null : num(r.customer_id),
    jobName: str(r.job_name),
    contactName: str(r.contact_name),
    status: r.status as JobStatus,
    inHandDate: isoDate(r.in_hand_date),
    productionDate: isoDate(r.production_date),
    goodsOrdered: Boolean(r.goods_ordered),
    poNumbers: str(r.po_numbers),
    decorationType: str(r.decoration_type),
    quantity: num(r.quantity),
    productionFacility: str(r.production_facility),
    salesOrderNumber: str(r.sales_order_number),
    invoiceNumber: str(r.invoice_number),
    notes: str(r.notes),
    estimateId: r.estimate_id == null ? null : num(r.estimate_id),
    lineItems,
    taxRate: num(r.tax_rate),
    taxOverrideAmount: r.tax_override_amount == null ? null : Number(r.tax_override_amount),
    shipToAddress: toShipToAddress(r),
    createdAt: iso(r.created_at) || "",
    updatedAt: iso(r.updated_at) || "",
    activities,
    files,
    filesFolderId: r.files_folder_id == null ? null : num(r.files_folder_id),
    artFolderId: r.folder_id == null ? null : num(r.folder_id),
    artFileCount,
    payments,
    paymentOverride: (r.payment_override as JobPaymentOverride) ?? null,
    mercuryArEntryId: r.mercury_ar_entry_id == null ? null : str(r.mercury_ar_entry_id),
    mercuryArSubtotal: r.mercury_ar_subtotal == null ? null : Number(r.mercury_ar_subtotal),
    mercuryArTax: r.mercury_ar_tax == null ? null : Number(r.mercury_ar_tax),
    shipments,
    shipmentNotifiedAt: iso(r.shipment_notified_at),
    orderConfirmationSentAt: iso(r.order_confirmation_sent_at),
    taxEstimate,
  };
}

/**
 * Subtotal, tax, and grand total for a job's own line items -- tax applies only to lines marked
 * taxable. When taxOverrideAmount is set (a live FL/NY ship-to the engine calculated cleanly),
 * that replaces the flat-rate calculation as the tax actually charged. Same shape as estimateTotals.
 */
export function jobTotals(job: Pick<Job, "lineItems" | "taxRate" | "taxOverrideAmount">) {
  const subtotal = job.lineItems.reduce((sum, li) => sum + li.quantity * li.unitPrice, 0);
  const taxableSubtotal = job.lineItems.filter((li) => li.taxable).reduce((sum, li) => sum + li.quantity * li.unitPrice, 0);
  const tax = job.taxOverrideAmount != null ? job.taxOverrideAmount : Math.round(taxableSubtotal * (job.taxRate / 100) * 100) / 100;
  return { subtotal, taxableSubtotal, tax, total: subtotal + tax };
}

/** Amounts actually collected across every settled payment on this job -- not the job's total, which can drift from it if line items change after a payment settles. */
export function jobAmountPaid(job: Pick<Job, "payments">): number {
  return job.payments.filter((p) => p.status === "paid").reduce((sum, p) => sum + p.amount, 0);
}

export type JobPaymentState = "paid" | "partial" | "not_paid";

/**
 * A manual override wins outright, same as before. Otherwise this compares
 * what's actually been collected against the job's *current* total, rather
 * than just checking whether any payment ever settled -- so a total that
 * changed after a payment went through is never silently reported as fully
 * paid, or shown as unpaid once it's just partially covered.
 */
export function jobPaymentState(job: Pick<Job, "payments" | "paymentOverride" | "lineItems" | "taxRate" | "taxOverrideAmount">): JobPaymentState {
  if (job.paymentOverride === "paid") return "paid";
  if (job.paymentOverride === "not_paid") return "not_paid";
  const collected = jobAmountPaid(job);
  if (collected <= 0.005) return "not_paid";
  const { total } = jobTotals(job);
  if (total <= 0 || collected >= total - 0.005) return "paid";
  return "partial";
}

/** What's still owed -- never negative, even if more has already been collected than the current total calls for. */
export function jobBalanceDue(job: Pick<Job, "payments" | "lineItems" | "taxRate" | "taxOverrideAmount">): number {
  const { total } = jobTotals(job);
  return Math.max(0, Math.round((total - jobAmountPaid(job)) * 100) / 100);
}

/** For call sites that only need a yes/no answer. */
export function jobIsPaid(job: Pick<Job, "payments" | "paymentOverride" | "lineItems" | "taxRate" | "taxOverrideAmount">): boolean {
  return jobPaymentState(job) === "paid";
}

function byJobId<T extends Row>(rows: readonly T[]): Map<number, T[]> {
  const map = new Map<number, T[]>();
  for (const r of rows) {
    const id = num(r.job_id);
    map.set(id, [...(map.get(id) || []), r]);
  }
  return map;
}

/** Latest tax_estimate per job id -- a job can be recalculated, so only the newest one counts. */
async function latestJobTaxEstimates(sql: Awaited<ReturnType<typeof db>>): Promise<Map<number, Row>> {
  const rows = await sql`
    select distinct on (invoice_id) * from tax_estimate where invoice_kind = 'job' order by invoice_id, calculated_at desc`;
  const map = new Map<number, Row>();
  for (const r of rows) map.set(Number(r.invoice_id), r);
  return map;
}

export async function listJobs(): Promise<Job[]> {
  const sql = await db();
  const [jobs, activities, files, lines, payments, shipments, estimates, artCounts] = await Promise.all([
    sql`select * from jobs order by updated_at desc`,
    sql`select * from job_activities order by created_at desc`,
    sql`select ff.*, j.id as job_id from folder_files ff join jobs j on j.files_folder_id = ff.folder_id order by ff.created_at desc`,
    sql`select * from job_line_items order by job_id, sort_order`,
    sql`select * from job_payments order by job_id, created_at desc`,
    sql`select * from job_shipments order by job_id, created_at desc`,
    latestJobTaxEstimates(sql),
    sql`select j.id as job_id, count(*) as count from folder_files ff join jobs j on j.folder_id = ff.folder_id group by j.id`,
  ]);
  const artCountByJob = new Map(artCounts.map((r) => [num(r.job_id), num(r.count)]));
  const activitiesByJob = byJobId(activities);
  const filesByJob = byJobId(files);
  const linesByJob = byJobId(lines);
  const paymentsByJob = byJobId(payments);
  const shipmentsByJob = byJobId(shipments);
  return jobs.map((r) =>
    toJob(
      r,
      (activitiesByJob.get(num(r.id)) || []).map(toActivity),
      (filesByJob.get(num(r.id)) || []).map(toFile),
      (linesByJob.get(num(r.id)) || []).map(toLineItem),
      (paymentsByJob.get(num(r.id)) || []).map(toPayment),
      (shipmentsByJob.get(num(r.id)) || []).map(toShipment),
      toJobTaxEstimate(estimates.get(num(r.id))),
      artCountByJob.get(num(r.id)) ?? 0,
    ),
  );
}

/** For a customer's record page: just their jobs, newest first. */
export async function listJobsByCustomer(customerId: number): Promise<Job[]> {
  const sql = await db();
  const [jobs, activities, files, lines, payments, shipments, estimates, artCounts] = await Promise.all([
    sql`select * from jobs where customer_id = ${customerId} order by created_at desc`,
    sql`select ja.* from job_activities ja join jobs j on j.id = ja.job_id where j.customer_id = ${customerId}`,
    sql`select ff.*, j.id as job_id from folder_files ff join jobs j on j.files_folder_id = ff.folder_id where j.customer_id = ${customerId}`,
    sql`select jl.* from job_line_items jl join jobs j on j.id = jl.job_id where j.customer_id = ${customerId} order by jl.job_id, jl.sort_order`,
    sql`select jp.* from job_payments jp join jobs j on j.id = jp.job_id where j.customer_id = ${customerId} order by jp.job_id, jp.created_at desc`,
    sql`select js.* from job_shipments js join jobs j on j.id = js.job_id where j.customer_id = ${customerId} order by js.job_id, js.created_at desc`,
    latestJobTaxEstimates(sql),
    sql`select j.id as job_id, count(*) as count from folder_files ff join jobs j on j.folder_id = ff.folder_id where j.customer_id = ${customerId} group by j.id`,
  ]);
  const artCountByJob = new Map(artCounts.map((r) => [num(r.job_id), num(r.count)]));
  const activitiesByJob = byJobId(activities);
  const filesByJob = byJobId(files);
  const linesByJob = byJobId(lines);
  const paymentsByJob = byJobId(payments);
  const shipmentsByJob = byJobId(shipments);
  return jobs.map((r) =>
    toJob(
      r,
      (activitiesByJob.get(num(r.id)) || []).map(toActivity),
      (filesByJob.get(num(r.id)) || []).map(toFile),
      (linesByJob.get(num(r.id)) || []).map(toLineItem),
      (paymentsByJob.get(num(r.id)) || []).map(toPayment),
      (shipmentsByJob.get(num(r.id)) || []).map(toShipment),
      toJobTaxEstimate(estimates.get(num(r.id))),
      artCountByJob.get(num(r.id)) ?? 0,
    ),
  );
}

/**
 * Every job across a client login's accessible customers, for the
 * client-facing My Jobs page -- skips internal activity notes, internal
 * files, and the staff-only tax estimate, since none of those are meant
 * for customer eyes.
 */
export async function listJobsForCustomerIds(customerIds: number[]): Promise<Job[]> {
  if (!customerIds.length) return [];
  const sql = await db();
  const [jobs, lines, payments, shipments] = await Promise.all([
    sql`select * from jobs where customer_id in ${sql(customerIds)} order by created_at desc`,
    sql`select jl.* from job_line_items jl join jobs j on j.id = jl.job_id where j.customer_id in ${sql(customerIds)} order by jl.job_id, jl.sort_order`,
    sql`select jp.* from job_payments jp join jobs j on j.id = jp.job_id where j.customer_id in ${sql(customerIds)} order by jp.job_id, jp.created_at desc`,
    sql`select js.* from job_shipments js join jobs j on j.id = js.job_id where j.customer_id in ${sql(customerIds)} order by js.job_id, js.created_at desc`,
  ]);
  const linesByJob = byJobId(lines);
  const paymentsByJob = byJobId(payments);
  const shipmentsByJob = byJobId(shipments);
  return jobs.map((r) =>
    toJob(
      r,
      [],
      [],
      (linesByJob.get(num(r.id)) || []).map(toLineItem),
      (paymentsByJob.get(num(r.id)) || []).map(toPayment),
      (shipmentsByJob.get(num(r.id)) || []).map(toShipment),
      null,
    ),
  );
}

/** A single job by id, for the PDF export route -- avoids loading every job just to print one. */
export async function getJob(id: number): Promise<Job | null> {
  const sql = await db();
  const [[row], activities, files, lines, payments, shipments, [estimate]] = await Promise.all([
    sql`select * from jobs where id = ${id}`,
    sql`select * from job_activities where job_id = ${id} order by created_at desc`,
    sql`select * from folder_files where folder_id = (select files_folder_id from jobs where id = ${id}) order by created_at desc`,
    sql`select * from job_line_items where job_id = ${id} order by sort_order`,
    sql`select * from job_payments where job_id = ${id} order by created_at desc`,
    sql`select * from job_shipments where job_id = ${id} order by created_at desc`,
    sql`select * from tax_estimate where invoice_kind = 'job' and invoice_id = ${String(id)} order by calculated_at desc limit 1`,
  ]);
  if (!row) return null;
  return toJob(
    row,
    activities.map(toActivity),
    files.map(toFile),
    lines.map(toLineItem),
    payments.map(toPayment),
    shipments.map(toShipment),
    toJobTaxEstimate(estimate),
  );
}

/** Looks up a job by its public invoice token -- the token is the only credential, so an unknown one just reads as "no job" rather than an error. */
export async function getJobByInvoiceToken(token: string): Promise<Job | null> {
  if (!token) return null;
  const sql = await db();
  const [row] = await sql`select id from jobs where invoice_token = ${token}`;
  if (!row) return null;
  return getJob(num(row.id));
}

/** Returns this job's public invoice-link token, generating and saving a random one on first use. */
export async function getOrCreateInvoiceToken(jobId: number): Promise<string> {
  const sql = await db();
  const [row] = await sql`select invoice_token from jobs where id = ${jobId}`;
  if (!row) throw new PortalError("That job no longer exists.", 404);
  if (row.invoice_token) return String(row.invoice_token);
  const token = randomBytes(24).toString("base64url");
  await sql`update jobs set invoice_token = ${token} where id = ${jobId}`;
  return token;
}

export type JobLineItemInput = {
  itemName: string;
  description: string;
  color: string;
  size: string;
  quantity: number;
  unitPrice: number;
  taxable: boolean;
  taxCategory: string;
};

export type JobInput = {
  customerId: number | null;
  jobName: string;
  contactName: string;
  inHandDate: string;
  goodsOrdered: boolean;
  poNumbers: string;
  decorationType: string;
  quantity: number;
  productionFacility: string;
  productionDate: string;
  salesOrderNumber: string;
  invoiceNumber: string;
  notes: string;
  /** Carried over from an approved estimate, or built up directly on the job -- unlike an estimate, a job may have none. */
  lineItems: JobLineItemInput[];
  taxRate: number;
  /** Blank fields mean "use the customer's shipping address" when the invoice is rendered. */
  shipToAddress: Address;
  /** Set internally when this job is auto-created from an approved estimate -- never from client input. */
  estimateId?: number | null;
};

function requireJob(input: JobInput) {
  if (!input.customerId) throw new PortalError("Choose a customer for this job.");
  if (!input.jobName.trim()) throw new PortalError("Give the job a name.");
  if (!Number.isInteger(input.quantity) || input.quantity < 0) {
    throw new PortalError("Quantity must be a whole number, 0 or more.");
  }
  for (const li of input.lineItems) {
    if (!li.itemName.trim()) throw new PortalError("Give every line item a name.");
    if (!Number.isInteger(li.quantity) || li.quantity <= 0) {
      throw new PortalError("Quantities must be whole numbers greater than 0.");
    }
    if (!Number.isFinite(li.unitPrice) || li.unitPrice < 0) {
      throw new PortalError("Unit prices can't be negative.");
    }
  }
  if (!Number.isFinite(input.taxRate) || input.taxRate < 0 || input.taxRate > 100) {
    throw new PortalError("Tax rate must be between 0 and 100.");
  }
}

/** Fills blank tax categories from the item record of the same name -- covers jobs made from estimates, and names typed without picking from the list. Left blank when same-named items disagree. */
async function fillTaxCategories(sql: Awaited<ReturnType<typeof db>>, lines: JobLineItemInput[]): Promise<JobLineItemInput[]> {
  const names = [...new Set(lines.filter((l) => !l.taxCategory).map((l) => l.itemName.trim().toLowerCase()))];
  if (!names.length) return lines;
  const rows = await sql`
    select n.name, min(c.tax_category) as tax_category
    from unnest(${names}::text[]) as n(name)
    join catalog_items c on lower(c.display_name) = n.name or lower(c.item_number) = n.name
    where c.tax_category <> ''
    group by n.name
    having count(distinct c.tax_category) = 1`;
  const byName = new Map(rows.map((r) => [str(r.name), str(r.tax_category)]));
  return lines.map((l) => (l.taxCategory ? l : { ...l, taxCategory: byName.get(l.itemName.trim().toLowerCase()) ?? "" }));
}

async function saveJobLineItems(tx: Awaited<ReturnType<typeof db>>, jobId: number, lineItems: JobLineItemInput[]) {
  await tx`delete from job_line_items where job_id = ${jobId}`;
  let sortOrder = 0;
  for (const li of lineItems) {
    await tx`
      insert into job_line_items (job_id, item_name, description, color, size, quantity, unit_price, taxable, tax_category, sort_order)
      values (
        ${jobId}, ${li.itemName}, ${li.description}, ${li.color}, ${li.size}, ${li.quantity}, ${li.unitPrice}, ${li.taxable},
        ${li.taxCategory}, ${sortOrder++}
      )`;
  }
}

function asFkError(error: unknown) {
  return (error as { code?: string }).code === "23503" ? new PortalError("Choose a valid customer.", 400) : error;
}

function describeChange(label: string, oldValue: string, newValue: string): string {
  if (!oldValue) return `${label} set to "${newValue}"`;
  if (!newValue) return `${label} cleared (was "${oldValue}")`;
  return `${label} changed from "${oldValue}" to "${newValue}"`;
}

/** Compares a job's current row against a save's input, as a list of human-readable change lines. */
function diffJob(existing: Row, input: JobInput): string[] {
  const changes: string[] = [];
  const oldCustomerId = existing.customer_id == null ? null : num(existing.customer_id);
  if (oldCustomerId !== input.customerId) changes.push("Customer changed");
  if (str(existing.job_name) !== input.jobName) {
    changes.push(describeChange("Job name", str(existing.job_name), input.jobName));
  }
  if (str(existing.contact_name) !== input.contactName) {
    changes.push(describeChange("Contact name", str(existing.contact_name), input.contactName));
  }
  if (isoDate(existing.in_hand_date) !== (input.inHandDate || "")) {
    changes.push(describeChange("In-hand date", isoDate(existing.in_hand_date), input.inHandDate));
  }
  if (Boolean(existing.goods_ordered) !== input.goodsOrdered) {
    changes.push(`Goods ordered marked as ${input.goodsOrdered ? "ordered" : "not ordered"}`);
  }
  if (str(existing.po_numbers) !== input.poNumbers) {
    changes.push(describeChange("PO numbers", str(existing.po_numbers), input.poNumbers));
  }
  if (str(existing.decoration_type) !== input.decorationType) {
    changes.push(describeChange("Decoration type", str(existing.decoration_type), input.decorationType));
  }
  if (num(existing.quantity) !== input.quantity) {
    changes.push(`Quantity changed from ${num(existing.quantity)} to ${input.quantity}`);
  }
  if (str(existing.production_facility) !== input.productionFacility) {
    changes.push(describeChange("Production facility", str(existing.production_facility), input.productionFacility));
  }
  if (isoDate(existing.production_date) !== (input.productionDate || "")) {
    changes.push(describeChange("Production date", isoDate(existing.production_date), input.productionDate));
  }
  if (str(existing.sales_order_number) !== input.salesOrderNumber) {
    changes.push(describeChange("Sales Order Number", str(existing.sales_order_number), input.salesOrderNumber));
  }
  if (str(existing.invoice_number) !== input.invoiceNumber) {
    changes.push(describeChange("Invoice Number", str(existing.invoice_number), input.invoiceNumber));
  }
  if (str(existing.notes) !== input.notes) {
    changes.push("Notes updated");
  }
  if (num(existing.tax_rate) !== input.taxRate) {
    changes.push(`Tax rate changed from ${num(existing.tax_rate)}% to ${input.taxRate}%`);
  }
  if (!addressEquals(toShipToAddress(existing), input.shipToAddress)) {
    changes.push("Ship to address updated");
  }
  return changes;
}

function addressEquals(a: Address, b: Address): boolean {
  return a.name === b.name && a.line1 === b.line1 && a.line2 === b.line2 && a.city === b.city && a.state === b.state && a.zip === b.zip;
}

const money = (n: number) => `$${n.toFixed(2)}`;

/** Same shape as jobTotals() in this file -- kept separate since it has to run against a plain line-item input (no id yet), not a full JobLineItem. */
function totalOf(lines: { quantity: number; unitPrice: number; taxable: boolean }[], taxRate: number): number {
  const subtotal = lines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0);
  const taxableSubtotal = lines.filter((l) => l.taxable).reduce((sum, l) => sum + l.quantity * l.unitPrice, 0);
  const tax = Math.round(taxableSubtotal * (taxRate / 100) * 100) / 100;
  return subtotal + tax;
}

/** A line item's identity for matching old against new across a save -- line items have no stable id across edits (saveJobLineItems replaces them all), so this matches by what the item actually is. */
function lineItemKey(l: { itemName: string; color: string; size: string }): string {
  return [l.itemName, l.color, l.size].map((s) => s.trim().toLowerCase()).join("|");
}

function lineItemLabel(l: { itemName: string; color: string; size: string }): string {
  return [l.itemName || "Item", l.color, l.size].filter(Boolean).join(" ");
}

/** Compares a job's current line items against a save's input, as human-readable change lines, plus the resulting total if it moved -- matched by name/color/size, since line items have no id that survives a save. */
function diffLineItems(existing: JobLineItem[], input: JobLineItemInput[], existingTaxRate: number, newTaxRate: number): string[] {
  const changes: string[] = [];
  const oldByKey = new Map(existing.map((l) => [lineItemKey(l), l]));
  const newByKey = new Map(input.map((l) => [lineItemKey(l), l]));

  for (const [key, oldLine] of oldByKey) {
    const newLine = newByKey.get(key);
    if (!newLine) {
      changes.push(`Removed line item "${lineItemLabel(oldLine)}"`);
      continue;
    }
    if (oldLine.quantity !== newLine.quantity) {
      changes.push(`"${lineItemLabel(oldLine)}" quantity changed from ${oldLine.quantity} to ${newLine.quantity}`);
    }
    if (oldLine.unitPrice !== newLine.unitPrice) {
      changes.push(`"${lineItemLabel(oldLine)}" unit price changed from ${money(oldLine.unitPrice)} to ${money(newLine.unitPrice)}`);
    }
  }
  for (const [key, newLine] of newByKey) {
    if (!oldByKey.has(key)) {
      changes.push(`Added line item "${lineItemLabel(newLine)}" (qty ${newLine.quantity} @ ${money(newLine.unitPrice)})`);
    }
  }

  const oldTotal = totalOf(existing, existingTaxRate);
  const newTotal = totalOf(input, newTaxRate);
  if (Math.abs(oldTotal - newTotal) > 0.005) {
    changes.push(`Total changed from ${money(oldTotal)} to ${money(newTotal)}`);
  }
  return changes;
}

/**
 * Records a sales tax estimate for a job (Job["taxEstimate"]), and, for a FL/NY ship-to that's
 * live for this tax date and the engine could calculate cleanly, persists that calculation as the
 * job's own tax_override_amount -- the real tax charged in place of the flat manual rate (see
 * isLiveForTaxDate() in sales-tax.ts for the one gate deciding this). Any other state, or a
 * calculation that needs review, clears the override so the manual rate stays in charge. Resolves
 * the ship-to against the customer's address when the job's own is blank, same fallback the
 * invoice PDF uses.
 */
async function estimateJobTax(jobId: number, customerId: number | null, shipToAddress: Address, lineItems: JobLineItemInput[]) {
  let shipTo = shipToAddress;
  if (isBlankAddress(shipTo) && customerId) {
    const customer = await getCustomer(customerId);
    if (customer) shipTo = customer.shippingAddress;
  }
  if (!shipTo.state || !lineItems.length) return;

  const taxDate = new Date().toISOString().slice(0, 10);
  const calc = await recordTaxEstimate({
    invoiceKind: "job",
    invoiceId: String(jobId),
    taxDate,
    customerId,
    shipTo: {
      street: [shipTo.line1, shipTo.line2].filter(Boolean).join(" "),
      city: shipTo.city,
      state: shipTo.state,
      zip: shipTo.zip,
    },
    lines: lineItems.map((li, i) => ({
      lineId: String(i),
      category: normalizeTaxCategory(li.taxCategory),
      quantity: li.quantity,
      unitPrice: li.unitPrice,
    })),
    shipping: null,
  });

  let overrideAmount: number | null = null;
  const state = shipTo.state.trim().toUpperCase();
  if (calc && calc.status === "calculated" && SALES_TAX_STATES.includes(state as SalesTaxState)) {
    const settings = await getSalesTaxStateSettings();
    const setting = settings.find((s) => s.state === state);
    if (setting && isLiveForTaxDate(setting, taxDate)) overrideAmount = calc.estimatedTax;
  }

  const sql = await db();
  await sql`update jobs set tax_override_amount = ${overrideAmount} where id = ${jobId}`;
}

export async function createJob(input: JobInput, createdBy: string): Promise<number> {
  requireJob(input);
  const sql = await db();
  input = { ...input, lineItems: await fillTaxCategories(sql, input.lineItems) };
  let id: number;
  try {
    id = await sql.begin(async (tx) => {
      // A blank Sales Order Number gets the next one off the shared counter,
      // so every job is numbered without staff having to track it themselves;
      // one given explicitly (e.g. importing older jobs) is kept as-is.
      const salesOrderNumber = input.salesOrderNumber.trim();
      const ship = input.shipToAddress;
      const [row] = await tx`
        insert into jobs (
          customer_id, job_name, contact_name, in_hand_date, goods_ordered, po_numbers,
          decoration_type, quantity, production_facility, production_date, sales_order_number, invoice_number, notes,
          tax_rate, estimate_id, ship_to_name, ship_to_line1, ship_to_line2, ship_to_city, ship_to_state, ship_to_zip, ship_to_country
        ) values (
          ${input.customerId}, ${input.jobName}, ${input.contactName}, ${input.inHandDate || null},
          ${input.goodsOrdered}, ${input.poNumbers}, ${input.decorationType}, ${input.quantity},
          ${input.productionFacility}, ${input.productionDate || null},
          ${salesOrderNumber || tx`'SO-GM' || nextval('sales_order_number_seq')::text`},
          ${input.invoiceNumber}, ${input.notes}, ${input.taxRate}, ${input.estimateId ?? null},
          ${ship.name}, ${ship.line1}, ${ship.line2}, ${ship.city}, ${ship.state}, ${ship.zip}, ${ship.country}
        ) returning id`;
      const newId = Number(row.id);
      await saveJobLineItems(tx, newId, input.lineItems);
      await tx`insert into job_activities (job_id, kind, body, created_by) values (${newId}, 'status', 'Job created', ${createdBy})`;
      return newId;
    });
  } catch (error) {
    throw asFkError(error);
  }
  await estimateJobTax(id, input.customerId, input.shipToAddress, input.lineItems);
  return id;
}

export async function updateJob(id: number, input: JobInput, createdBy: string) {
  requireJob(input);
  const sql = await db();
  try {
    await sql.begin(async (tx) => {
      const [existing] = await tx`select * from jobs where id = ${id} for update`;
      if (!existing) throw new PortalError("That job no longer exists.", 404);
      const existingLines = (await tx`select * from job_line_items where job_id = ${id} order by sort_order`).map(toLineItem);
      const changes = diffJob(existing, input);
      changes.push(...diffLineItems(existingLines, input.lineItems, num(existing.tax_rate), input.taxRate));
      const ship = input.shipToAddress;
      await tx`
        update jobs set
          customer_id = ${input.customerId}, job_name = ${input.jobName}, contact_name = ${input.contactName},
          in_hand_date = ${input.inHandDate || null}, goods_ordered = ${input.goodsOrdered},
          po_numbers = ${input.poNumbers}, decoration_type = ${input.decorationType},
          quantity = ${input.quantity}, production_facility = ${input.productionFacility},
          production_date = ${input.productionDate || null},
          sales_order_number = ${input.salesOrderNumber}, invoice_number = ${input.invoiceNumber},
          notes = ${input.notes}, tax_rate = ${input.taxRate},
          ship_to_name = ${ship.name}, ship_to_line1 = ${ship.line1}, ship_to_line2 = ${ship.line2},
          ship_to_city = ${ship.city}, ship_to_state = ${ship.state}, ship_to_zip = ${ship.zip}, ship_to_country = ${ship.country},
          updated_at = now()
        where id = ${id}`;
      await saveJobLineItems(tx, id, input.lineItems);
      for (const message of changes) {
        await tx`insert into job_activities (job_id, kind, body, created_by) values (${id}, 'change', ${message}, ${createdBy})`;
      }
    });
  } catch (error) {
    throw asFkError(error);
  }
  await estimateJobTax(id, input.customerId, input.shipToAddress, input.lineItems);
}

export async function setJobStatus(id: number, status: JobStatus, createdBy: string) {
  const sql = await db();
  const result = await sql.begin(async (tx) => {
    const [job] = await tx`select * from jobs where id = ${id} for update`;
    if (!job) throw new PortalError("That job no longer exists.", 404);
    const changed = str(job.status) !== status;
    await tx`update jobs set status = ${status}, updated_at = now() where id = ${id}`;
    if (changed) {
      const label = JOB_STATUS_LABEL[status];
      await tx`
        insert into job_activities (job_id, kind, body, created_by) values (${id}, 'status', ${`Status changed to ${label}`}, ${createdBy})`;
    }
    return { changed, customerId: Number(job.customer_id), jobName: str(job.job_name), salesOrderNumber: str(job.sales_order_number) };
  });

  if (result.changed && status === "in_production") {
    notifyJobProcessingStarted(id, result).catch((error) => {
      console.error("[jobs] processing-started email failed", error);
    });
  }
}

/** Best-effort: emails the customer once a job moves into production. Never blocks or reverts the status change itself. */
async function notifyJobProcessingStarted(
  jobId: number,
  job: { customerId: number; jobName: string; salesOrderNumber: string },
): Promise<void> {
  const customer = await getCustomer(job.customerId);
  const email = customer?.emails[0];
  if (!email) return;
  const label = job.salesOrderNumber ? `Sales Order ${job.salesOrderNumber}` : job.jobName || `Job #${jobId}`;
  const vars = { order_number: label, customer_name: customer?.firstName || "there" };
  const template = await getEmailTemplate("processing_started");
  const subject = fillSubject(template.subject, vars);
  const html = await wrapEmailHtml(fillTemplate(template.body, vars));
  try {
    await sendEmail({ to: email, from: template.from, subject, html });
  } catch (error) {
    await logJobEmail({ id: jobId, customerId: job.customerId }, "processing_started", email, subject, html, "failed", error instanceof Error ? error.message : String(error));
    throw error;
  }
  await logJobEmail({ id: jobId, customerId: job.customerId }, "processing_started", email, subject, html, "sent");
}

const JOB_ART_ROOT_FOLDER_NAME = "Submitted Art";

/**
 * Lazily creates (only the first time a customer's uploaded art is saved
 * for this job) the Files folder it lives in -- a shared "Submitted Art"
 * folder at the root, then an "<order number> -- Submitted Art" subfolder
 * for this specific job -- and remembers it on the job row so later
 * uploads for the same job reuse it. Mirrors ensurePurchaseOrderFolder in
 * purchase-orders.ts.
 */
export async function ensureJobArtFolder(id: number, createdBy: string): Promise<number> {
  const sql = await db();
  const [job] = await sql`select folder_id, sales_order_number, job_name from jobs where id = ${id}`;
  if (!job) throw new PortalError("That job no longer exists.", 404);
  if (job.folder_id != null) return Number(job.folder_id);

  const label = str(job.sales_order_number) || str(job.job_name) || `Job #${id}`;
  const rootId = await findOrCreateFolder(JOB_ART_ROOT_FOLDER_NAME, null, createdBy);
  const folderId = await findOrCreateFolder(`${label} -- Submitted Art`, rootId, createdBy);
  await sql`update jobs set folder_id = ${folderId} where id = ${id}`;
  return folderId;
}

/** Sets a job's scheduled production date without needing its other fields -- used by the Calendar view's click-to-schedule and drag-to-reschedule. */
export async function setJobProductionDate(id: number, productionDate: string, createdBy: string) {
  const sql = await db();
  return sql.begin(async (tx) => {
    const [job] = await tx`select * from jobs where id = ${id} for update`;
    if (!job) throw new PortalError("That job no longer exists.", 404);
    const previous = isoDate(job.production_date);
    if (previous === productionDate) return;
    await tx`update jobs set production_date = ${productionDate || null}, updated_at = now() where id = ${id}`;
    await tx`
      insert into job_activities (job_id, kind, body, created_by)
      values (${id}, 'change', ${describeChange("Production date", previous, productionDate)}, ${createdBy})`;
  });
}

const PAYMENT_OVERRIDE_LABEL: Record<"paid" | "not_paid", string> = { paid: "Paid", not_paid: "Not Paid" };

/** Sets or clears the manual Paid/Not Paid override, for jobs settled outside Stripe or billed with no prepayment. */
export async function setJobPaymentOverride(id: number, override: JobPaymentOverride, createdBy: string) {
  const sql = await db();
  return sql.begin(async (tx) => {
    const [job] = await tx`select payment_override from jobs where id = ${id} for update`;
    if (!job) throw new PortalError("That job no longer exists.", 404);
    const changed = (job.payment_override ?? null) !== override;
    await tx`update jobs set payment_override = ${override}, updated_at = now() where id = ${id}`;
    if (changed) {
      const body = override ? `Payment marked ${PAYMENT_OVERRIDE_LABEL[override]} (override)` : "Payment status override cleared";
      await tx`insert into job_activities (job_id, kind, body, created_by) values (${id}, 'change', ${body}, ${createdBy})`;
    }
  });
}

/** Records that this invoice has been posted to Mercury Books as an invoice (Accounts Receivable / Sales Revenue / Sales Tax Payable). */
export async function markJobMercuryArPosted(jobId: number, invoiceId: string, subtotal: number, tax: number) {
  const sql = await db();
  await sql`update jobs set mercury_ar_entry_id = ${invoiceId}, mercury_ar_subtotal = ${subtotal}, mercury_ar_tax = ${tax} where id = ${jobId}`;
  await sql`insert into job_activities (job_id, kind, body, created_by) values (${jobId}, 'change', ${`Posted invoice to Mercury Books (invoice ${invoiceId})`}, 'Mercury sync')`;
}

/** Records that an already-posted Mercury invoice was corrected in place to match the job's current subtotal/tax. */
export async function recordJobMercuryArCorrection(jobId: number, subtotal: number, tax: number) {
  const sql = await db();
  await sql`update jobs set mercury_ar_subtotal = ${subtotal}, mercury_ar_tax = ${tax} where id = ${jobId}`;
  await sql`insert into job_activities (job_id, kind, body, created_by) values (${jobId}, 'change', 'Corrected Mercury Books invoice for a changed invoice amount', 'Mercury sync')`;
}

export async function addJobActivity(jobId: number, body: string, createdBy: string) {
  if (!body.trim()) throw new PortalError("Write something before saving.");
  const sql = await db();
  const rows = await sql`select id from jobs where id = ${jobId}`;
  if (!rows.length) throw new PortalError("That job no longer exists.", 404);
  await sql`insert into job_activities (job_id, kind, body, created_by) values (${jobId}, 'note', ${body}, ${createdBy})`;
  await sql`update jobs set updated_at = now() where id = ${jobId}`;
}

/** Leaves this job's Files folders (Submitted Art and general Files) and their files in place, same as deleting a customer or purchase order -- only the job row itself goes. */
export async function deleteJob(id: number) {
  const sql = await db();
  await sql`delete from jobs where id = ${id}`;
}

const JOB_FILES_ROOT_FOLDER_NAME = "Job Files";

/**
 * Lazily creates (only on a job's first general file upload) the Files folder it lives in -- a
 * shared "Job Files" folder at the root, then a subfolder named for this job's order number -- and
 * remembers it on the job row so later uploads reuse it. Separate from ensureJobArtFolder's
 * "Submitted Art" folder above; mirrors ensureCustomerFolder in customers.ts.
 */
export async function ensureJobFilesFolder(id: number, createdBy: string): Promise<number> {
  const sql = await db();
  const [job] = await sql`select files_folder_id, sales_order_number, job_name from jobs where id = ${id}`;
  if (!job) throw new PortalError("That job no longer exists.", 404);
  if (job.files_folder_id != null) return Number(job.files_folder_id);

  const label = str(job.sales_order_number) || str(job.job_name) || `Job #${id}`;
  const rootId = await findOrCreateFolder(JOB_FILES_ROOT_FOLDER_NAME, null, createdBy);
  const folderId = await findOrCreateFolder(label, rootId, createdBy);
  await sql`update jobs set files_folder_id = ${folderId} where id = ${id}`;
  return folderId;
}

/** Resolves a job's own general-files folder, then deletes the file from it -- so staff can't delete a file via a job id that isn't actually that file's folder. */
export async function deleteJobFile(jobId: number, fileId: number): Promise<void> {
  const sql = await db();
  const [row] = await sql`select files_folder_id from jobs where id = ${jobId}`;
  if (!row || row.files_folder_id == null) return;
  await deleteFolderFile(Number(row.files_folder_id), fileId);
}

const customerName = (c: Customer) =>
  (c.kind === "company" ? c.companyName : [c.firstName, c.lastName].filter(Boolean).join(" ")) || "Customer";

/**
 * Creates a payment link priced straight from this job's own line items
 * (external/ad-hoc pricing -- nothing is pre-registered as a Stripe
 * product or PayPal catalog item, since the catalog here is whatever's on
 * the job), through whichever processor is asked for. Records a pending
 * job_payments row so the processor's webhook has something to flip to
 * paid. PayPal is the default; Stripe stays available as the other option.
 */
export async function requestJobPayment(
  job: Job,
  customer: Customer,
  siteUrl: string,
  createdBy: string,
  requestedProvider?: JobPaymentProvider,
  requestedAmount?: number,
): Promise<{ url: string }> {
  const { tax, total } = jobTotals(job);
  if (total <= 0) throw new PortalError("Add line items with an amount before requesting payment.");
  const balanceDue = jobBalanceDue(job);
  if (requestedAmount == null && balanceDue <= 0) throw new PortalError("This job has already been paid in full.");
  const amount = requestedAmount != null ? Math.round(requestedAmount * 100) / 100 : balanceDue;
  if (!(amount > 0)) throw new PortalError("Enter an amount greater than zero.");
  const label = job.salesOrderNumber ? `Sales Order ${job.salesOrderNumber}` : job.jobName || `Job #${job.id}`;
  // Whichever processor the caller asked for, as long as it's actually enabled -- never trusts a
  // caller's choice blindly, since a stale page or a crafted request could ask for a disabled one.
  const provider = resolveProvider(await getPaymentProcessorSettings(), requestedProvider);
  // The itemized breakdown (real line items, real per-item tax) only makes sense when this request
  // covers the job's whole current total and nothing's been collected yet -- a partial amount, or a
  // top-up after the total changed, gets one flat line for exactly what's being asked for instead,
  // since there's no clean way to prorate individual items/tax down to an arbitrary dollar figure.
  const isFullItemized = jobAmountPaid(job) <= 0.005 && Math.abs(amount - total) < 0.005;
  const flatLineLabel = jobAmountPaid(job) > 0.005 ? "Balance due" : "Payment";

  if (provider === "paypal") {
    const { invoiceId, viewUrl } = await createPaypalInvoice({
      // Same label shown in Finance (invoices.ts) and on the Job Board card (jobs-app.tsx's invoiceLabel()) -- PayPal requires it to be unique per account, which createPaypalInvoice handles by reusing an existing invoice under this number if there is one, or by appending "-2", "-3"... once a prior request on this job already settled under it.
      invoiceNumber: job.invoiceNumber || `INV-${String(job.id).padStart(5, "0")}`,
      reference: label,
      customerName: customerName(customer),
      description: `${label} — ${customerName(customer)}`,
      // A live FL/NY override is a calculated dollar amount, not a flat percent -- added as its
      // own non-taxable line (same trick the Stripe path below uses) instead of per-item percent tax.
      taxRatePercent: isFullItemized && job.taxOverrideAmount == null ? job.taxRate : 0,
      lineItems: isFullItemized
        ? [
            ...job.lineItems
              .filter((li) => li.quantity > 0 && li.unitPrice > 0)
              .map((li) => ({
                name: li.itemName || "Item",
                description: [li.color, li.size, li.description].filter(Boolean).join(" · "),
                quantity: li.quantity,
                unitPrice: li.unitPrice,
                taxable: li.taxable,
              })),
            ...(job.taxOverrideAmount != null && tax > 0
              ? [{ name: "Sales tax", description: "", quantity: 1, unitPrice: tax, taxable: false }]
              : []),
          ]
        : [{ name: flatLineLabel, description: label, quantity: 1, unitPrice: amount, taxable: false }],
    });
    const sql = await db();
    await sql`
      insert into job_payments (job_id, provider, paypal_invoice_id, status, amount, checkout_url, created_by)
      values (${job.id}, 'paypal', ${invoiceId}, 'pending', ${amount}, ${viewUrl}, ${createdBy})`;
    return { url: viewUrl };
  }

  const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = isFullItemized
    ? job.lineItems
        .filter((li) => li.quantity > 0 && li.unitPrice > 0)
        .map((li) => ({
          quantity: li.quantity,
          price_data: {
            currency: "usd",
            unit_amount: Math.round(li.unitPrice * 100),
            product_data: {
              name: li.itemName || "Item",
              description: [li.color, li.size, li.description].filter(Boolean).join(" · ") || undefined,
            },
          },
        }))
    : [
        {
          quantity: 1,
          price_data: { currency: "usd", unit_amount: Math.round(amount * 100), product_data: { name: flatLineLabel } },
        },
      ];
  if (isFullItemized && tax > 0) {
    lineItems.push({
      quantity: 1,
      price_data: { currency: "usd", unit_amount: Math.round(tax * 100), product_data: { name: "Sales tax" } },
    });
  }

  const session = await stripeClient().checkout.sessions.create({
    mode: "payment",
    line_items: lineItems,
    customer_email: customer.emails[0] || undefined,
    success_url: `${siteUrl}/pay/thanks?status=success`,
    cancel_url: `${siteUrl}/pay/thanks?status=cancelled`,
    metadata: { jobId: String(job.id) },
    payment_intent_data: { description: `${label} — ${customerName(customer)}` },
  });
  if (!session.url) throw new PortalError("Stripe didn't return a checkout link. Try again.");

  const sql = await db();
  await sql`
    insert into job_payments (job_id, provider, stripe_session_id, status, amount, checkout_url, created_by)
    values (${job.id}, 'stripe', ${session.id}, 'pending', ${amount}, ${session.url}, ${createdBy})`;
  return { url: session.url };
}

/** Applied by the Stripe webhook once a session resolves; never called from anywhere a user directly drives. */
export async function markJobPaymentStatus(stripeSessionId: string, status: Exclude<JobPaymentStatus, "pending">) {
  const sql = await db();
  await sql`
    update job_payments
    set status = ${status}, paid_at = case when ${status} = 'paid' then now() else paid_at end
    where stripe_session_id = ${stripeSessionId}`;
}

/** Applied by the PayPal webhook once an order's funds are captured; never called from anywhere a user directly drives. */
export async function markJobPaymentPaidByPaypalOrder(orderId: string) {
  const sql = await db();
  await sql`update job_payments set status = 'paid', paid_at = now() where paypal_order_id = ${orderId}`;
}

/** Applied by the PayPal webhook once a hosted invoice is paid; never called from anywhere a user directly drives. */
export async function markJobPaymentPaidByPaypalInvoice(invoiceId: string) {
  const sql = await db();
  await sql`update job_payments set status = 'paid', paid_at = now() where paypal_invoice_id = ${invoiceId}`;
}

/** Removes a stale or mistaken payment link -- refuses to delete one that's already been paid, since that's a financial record. */
export async function deleteJobPayment(jobId: number, paymentId: number) {
  const sql = await db();
  const rows = await sql`select status from job_payments where id = ${paymentId} and job_id = ${jobId}`;
  if (!rows.length) throw new PortalError("That payment link no longer exists.", 404);
  if (rows[0].status === "paid") throw new PortalError("Can't delete a payment that's already been paid.");
  await sql`delete from job_payments where id = ${paymentId}`;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Adds one tracking number to a job's shipment -- a shipment with several cartons gets one of these per carton. */
export async function addJobShipment(jobId: number, trackingNumber: string, carrier: string, createdBy: string): Promise<JobShipment> {
  const tracking = trackingNumber.trim();
  if (!tracking) throw new PortalError("Enter a tracking number.");
  const sql = await db();
  const [row] = await sql`
    insert into job_shipments (job_id, tracking_number, carrier, created_by)
    values (${jobId}, ${tracking}, ${carrier.trim()}, ${createdBy})
    returning *`;
  await sql`insert into job_activities (job_id, kind, body, created_by) values (${jobId}, 'change', ${`Added tracking number ${tracking}${carrier ? ` (${carrier})` : ""}`}, ${createdBy})`;
  return toShipment(row);
}

/** Removes a tracking number, e.g. one entered by mistake. */
export async function deleteJobShipment(jobId: number, shipmentId: number) {
  const sql = await db();
  const rows = await sql`delete from job_shipments where id = ${shipmentId} and job_id = ${jobId} returning id`;
  if (!rows.length) throw new PortalError("That tracking number no longer exists.", 404);
}

/**
 * Emails the customer their shipped line items and tracking numbers.
 * Requires at least one tracking number on the job and an email on file
 * for the customer. Records when it was sent so the Job Board can show
 * that without staff needing to remember, and so a resend is deliberate.
 */
export async function sendJobShipmentNotification(job: Job, customer: Customer, createdBy: string): Promise<void> {
  if (!job.shipments.length) throw new PortalError("Add a tracking number before sending a shipment notification.");
  const email = customer.emails[0];
  if (!email) throw new PortalError("This customer has no email on file.");

  const label = job.salesOrderNumber ? `Sales Order ${job.salesOrderNumber}` : job.jobName || `Job #${job.id}`;
  const vars = { order_number: label, customer_name: customer.firstName || "there" };

  const itemRows = job.lineItems
    .filter((li) => li.quantity > 0)
    .map((li) => {
      const variant = [li.color, li.size].filter(Boolean).map(escapeHtml).join(", ");
      return `<tr><td style="padding:6px 12px;border-bottom:1px solid #e5e5e5;">${escapeHtml(li.itemName || "Item")}${
        variant ? ` <span style="color:#666;">(${variant})</span>` : ""
      }</td><td style="padding:6px 12px;border-bottom:1px solid #e5e5e5;text-align:right;">${li.quantity}</td></tr>`;
    })
    .join("");

  const trackingRows = job.shipments
    .map((s) => {
      const url = carrierTrackingUrl(s.carrier, s.trackingNumber);
      const trackingCell = url
        ? `<a href="${url}" style="color:#1a56db;">${escapeHtml(s.trackingNumber)}</a>`
        : escapeHtml(s.trackingNumber);
      return `<tr><td style="padding:6px 12px;border-bottom:1px solid #e5e5e5;">${escapeHtml(s.carrier || "Carrier")}</td><td style="padding:6px 12px;border-bottom:1px solid #e5e5e5;">${trackingCell}</td></tr>`;
    })
    .join("");

  const template = await getEmailTemplate("shipment_confirmation");
  const subject = fillSubject(template.subject, vars);
  const html = await wrapEmailHtml(`
    ${fillTemplate(template.body, vars)}
    <h3 style="margin-bottom:4px;">Items</h3>
    <table style="width:100%;border-collapse:collapse;">${itemRows}</table>
    <h3 style="margin-top:24px;margin-bottom:4px;">Tracking</h3>
    <table style="width:100%;border-collapse:collapse;">${trackingRows}</table>
  `);

  try {
    await sendEmail({ to: email, from: template.from, subject, html });
  } catch (error) {
    await logJobEmail(job, "shipment_confirmation", email, subject, html, "failed", error instanceof Error ? error.message : String(error));
    throw error;
  }
  await logJobEmail(job, "shipment_confirmation", email, subject, html, "sent");

  const sql = await db();
  await sql`update jobs set shipment_notified_at = now() where id = ${job.id}`;
  await sql`insert into job_activities (job_id, kind, body, created_by) values (${job.id}, 'change', 'Sent shipment notification to customer', ${createdBy})`;
}

/**
 * Emails the customer an order confirmation for a job staff entered
 * directly on the Job Board. Online-checkout orders already get this
 * automatically when the order is captured; this is the same email for
 * everything else (phone orders, in-person, etc.), sent on demand since
 * there's no single "order placed" moment to hook it to.
 */
export async function sendJobOrderConfirmation(job: Job, customer: Customer, createdBy: string): Promise<void> {
  const email = customer.emails[0];
  if (!email) throw new PortalError("This customer has no email on file.");

  const label = job.salesOrderNumber ? `Sales Order ${job.salesOrderNumber}` : job.jobName || `Job #${job.id}`;
  const { total } = jobTotals(job);
  const vars = { order_number: label, customer_name: customer.firstName || "there", total: money(total) };

  const itemRows = job.lineItems
    .filter((li) => li.quantity > 0)
    .map((li) => {
      const variant = [li.color, li.size].filter(Boolean).map(escapeHtml).join(", ");
      return `<tr><td style="padding:6px 12px;border-bottom:1px solid #e5e5e5;">${escapeHtml(li.itemName || "Item")}${
        variant ? ` <span style="color:#666;">(${variant})</span>` : ""
      }</td><td style="padding:6px 12px;border-bottom:1px solid #e5e5e5;text-align:right;">${li.quantity}</td><td style="padding:6px 12px;border-bottom:1px solid #e5e5e5;text-align:right;">${money(li.quantity * li.unitPrice)}</td></tr>`;
    })
    .join("");

  const template = await getEmailTemplate("order_confirmation");
  const subject = fillSubject(template.subject, vars);
  const html = await wrapEmailHtml(`
    ${fillTemplate(template.body, vars)}
    <table style="width:100%;border-collapse:collapse;">
      <thead><tr>
        <th style="padding:6px 12px;text-align:left;border-bottom:2px solid #1e293b;">Item</th>
        <th style="padding:6px 12px;text-align:right;border-bottom:2px solid #1e293b;">Qty</th>
        <th style="padding:6px 12px;text-align:right;border-bottom:2px solid #1e293b;">Price</th>
      </tr></thead>
      <tbody>${itemRows}</tbody>
      <tfoot><tr>
        <td colspan="2" style="padding:8px 12px;text-align:right;font-weight:bold;">Total</td>
        <td style="padding:8px 12px;text-align:right;font-weight:bold;">${money(total)}</td>
      </tr></tfoot>
    </table>
  `);

  try {
    await sendEmail({ to: email, from: template.from, subject, html });
  } catch (error) {
    await logJobEmail(job, "order_confirmation", email, subject, html, "failed", error instanceof Error ? error.message : String(error));
    throw error;
  }
  await logJobEmail(job, "order_confirmation", email, subject, html, "sent");

  const sql = await db();
  await sql`update jobs set order_confirmation_sent_at = now() where id = ${job.id}`;
  await sql`insert into job_activities (job_id, kind, body, created_by) values (${job.id}, 'change', 'Sent order confirmation to customer', ${createdBy})`;
}
