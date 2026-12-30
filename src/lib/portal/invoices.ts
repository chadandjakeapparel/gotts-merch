import { listCustomers, setCustomerMercuryId } from "./customers";
import { PortalError } from "./http";
import { jobAmountPaid, jobBalanceDue, jobPaymentState, jobTotals, listJobs, markJobMercuryArPosted, recordJobMercuryArCorrection } from "./jobs";
import { createMercuryInvoice, findOrCreateMercuryCustomer, MERCURY_LEDGERS, reconcileMercuryInvoiceLines, type MercuryInvoiceLine } from "./mercury";
import type { Customer, CustomerPaymentTerms, Job } from "./types";

const TERMS_DAYS: Record<CustomerPaymentTerms, number> = {
  due_on_receipt: 0,
  net_15: 15,
  net_30: 30,
  net_60: 60,
};

export type InvoiceLedgerStatus = "open" | "overdue" | "paid";

export type InvoiceLedgerEntry = {
  jobId: number;
  invoiceNumber: string;
  customerId: number;
  customerName: string;
  /** "YYYY-MM-DD" */
  invoiceDate: string;
  /** "YYYY-MM-DD", invoice date plus the customer's payment terms at read time */
  dueDate: string;
  total: number;
  amountPaid: number;
  balanceDue: number;
  status: InvoiceLedgerStatus;
  /** True when something's been collected but not the full (current) total -- status is still open/overdue by due date, same as any other balance owed; this just flags that it's not starting from zero. */
  partiallyPaid: boolean;
  paymentTerms: CustomerPaymentTerms;
  /** Whether this invoice is posted in Mercury Books and matches its current subtotal/tax -- Mercury has no API way to record payment collection, so this never reflects paid status, only the invoice itself. */
  mercurySynced: boolean;
};

const customerName = (c: Pick<Customer, "kind" | "companyName" | "firstName" | "lastName">) =>
  c.kind === "company" ? c.companyName || "Unnamed company" : [c.firstName, c.lastName].filter(Boolean).join(" ") || "Unnamed customer";

/** Dollar-amount comparison tolerant of floating-point noise. */
const amountsEqual = (a: number, b: number) => Math.abs(a - b) < 0.005;

/** Whether the job's posted Mercury invoice (if any) still matches its current subtotal/tax. */
function arIsSynced(job: Job, subtotal: number, tax: number): boolean {
  if (!job.mercuryArEntryId) return false;
  if (job.mercuryArSubtotal == null || job.mercuryArTax == null) return false;
  return amountsEqual(job.mercuryArSubtotal, subtotal) && amountsEqual(job.mercuryArTax, tax);
}

/** The invoice's line items in Mercury: Sales Revenue (subtotal) and Sales Tax Payable (tax, omitted when there's no tax) -- Mercury books the Accounts Receivable debit itself from these. */
function invoiceLines(invoiceLabel: string, subtotal: number, tax: number): MercuryInvoiceLine[] {
  const lines: MercuryInvoiceLine[] = [{ ledgerId: MERCURY_LEDGERS.salesRevenue, description: `Invoice ${invoiceLabel}`, amount: subtotal }];
  if (tax > 0) lines.push({ ledgerId: MERCURY_LEDGERS.salesTaxPayable, description: `Sales tax - Invoice ${invoiceLabel}`, amount: tax });
  return lines;
}

/** The desired line shape for reconciliation -- includes the Sales Tax Payable line even at $0 so a stale tax line gets removed if an invoice's tax drops to zero. */
function invoiceDesiredLines(invoiceLabel: string, subtotal: number, tax: number): MercuryInvoiceLine[] {
  return [
    { ledgerId: MERCURY_LEDGERS.salesRevenue, description: `Invoice ${invoiceLabel}`, amount: subtotal },
    { ledgerId: MERCURY_LEDGERS.salesTaxPayable, description: `Sales tax - Invoice ${invoiceLabel}`, amount: tax },
  ];
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** A job's due date from its creation date and the customer's payment terms -- shared with the client-facing My Jobs page so its "overdue" reading matches this ledger's. */
export function invoiceDueDate(invoiceDate: string, paymentTerms: CustomerPaymentTerms): string {
  return addDays(invoiceDate, TERMS_DAYS[paymentTerms]);
}

/**
 * A read-only accounts-receivable view over Jobs: every job with a customer
 * and billable line items is its own invoice, the same precondition the
 * Invoice PDF export already enforces. Nothing here is persisted -- due
 * dates and status are computed fresh each time from the customer's
 * current payment terms and today's date, so this can't drift from them.
 */
export async function listInvoiceLedger(): Promise<InvoiceLedgerEntry[]> {
  const [jobs, customers] = await Promise.all([listJobs(), listCustomers()]);
  const customerById = new Map(customers.map((c) => [c.id, c]));
  const today = new Date().toISOString().slice(0, 10);

  const entries: InvoiceLedgerEntry[] = [];
  for (const job of jobs) {
    if (!job.customerId || !job.lineItems.length) continue;
    const customer = customerById.get(job.customerId);
    if (!customer) continue;
    const { subtotal, tax, total } = jobTotals(job);
    if (total <= 0) continue;

    const paymentState = jobPaymentState(job);
    const fullyPaid = paymentState === "paid";
    const invoiceDate = job.createdAt.slice(0, 10);
    const dueDate = addDays(invoiceDate, TERMS_DAYS[customer.paymentTerms]);
    const status: InvoiceLedgerStatus = fullyPaid ? "paid" : dueDate < today ? "overdue" : "open";

    entries.push({
      jobId: job.id,
      invoiceNumber: job.invoiceNumber || `INV-${String(job.id).padStart(5, "0")}`,
      customerId: customer.id,
      customerName: customerName(customer),
      invoiceDate,
      dueDate,
      total,
      amountPaid: fullyPaid ? total : jobAmountPaid(job),
      balanceDue: fullyPaid ? 0 : jobBalanceDue(job),
      status,
      partiallyPaid: paymentState === "partial",
      paymentTerms: customer.paymentTerms,
      mercurySynced: arIsSynced(job, subtotal, tax),
    });
  }

  return entries.sort((a, b) => (a.invoiceDate < b.invoiceDate ? 1 : a.invoiceDate > b.invoiceDate ? -1 : 0));
}

export type MercurySyncResult = {
  posted: number;
  remaining: number;
  succeeded: { jobId: number; invoiceNumber: string }[];
  errors: { jobId: number; invoiceNumber: string; message: string }[];
};

/**
 * Posts and keeps current the Mercury Books invoice (Accounts Receivable /
 * Sales Revenue / Sales Tax Payable) for every billable job -- idempotent
 * and self-correcting: a job's stored invoice id plus the subtotal/tax it
 * was posted with means "already posted, as of this amount," so a job
 * whose total has since changed gets its existing Mercury invoice corrected
 * in place (its lines updated, never re-created as a duplicate). Payment
 * collection isn't posted here at all -- Mercury only marks an invoice paid
 * by matching a real, settled bank transaction, which has to happen in
 * Mercury itself. Posts at most `limit` changes per call (one at a time,
 * with a short pause between, well under Mercury's rate limit) so a single
 * call can't outlast a serverless function's time limit; call again while
 * `remaining` is nonzero.
 */
export async function syncInvoicesToMercury(limit = 15): Promise<MercurySyncResult> {
  const [jobs, customers] = await Promise.all([listJobs(), listCustomers()]);
  const customerById = new Map(customers.map((c) => [c.id, c]));

  type Posting = { jobId: number; invoiceLabel: string; post: () => Promise<void> };
  const pending: Posting[] = [];

  // Caches a customer's Mercury customer id for the rest of this run, so several unsynced jobs
  // for the same new customer only look it up / create it in Mercury once, not once per job.
  const mercuryCustomerCache = new Map<number, string>();
  async function mercuryCustomerIdFor(customer: Customer): Promise<string> {
    if (customer.mercuryCustomerId) return customer.mercuryCustomerId;
    const cached = mercuryCustomerCache.get(customer.id);
    if (cached) return cached;
    const email = customer.emails[0];
    if (!email) throw new PortalError(`${customerName(customer)} has no email on file -- Mercury requires one to create its customer record.`, 400);
    const mercuryCustomerId = await findOrCreateMercuryCustomer(customerName(customer), email);
    await setCustomerMercuryId(customer.id, mercuryCustomerId);
    mercuryCustomerCache.set(customer.id, mercuryCustomerId);
    return mercuryCustomerId;
  }

  for (const job of jobs) {
    if (!job.customerId || !job.lineItems.length) continue;
    const customer = customerById.get(job.customerId);
    if (!customer) continue;
    const { subtotal, tax, total } = jobTotals(job);
    if (total <= 0) continue;

    const invoiceLabel = job.invoiceNumber || `INV-${String(job.id).padStart(5, "0")}`;
    const invoiceDate = job.createdAt.slice(0, 10);
    const dueDate = addDays(invoiceDate, TERMS_DAYS[customer.paymentTerms]);

    if (!job.mercuryArEntryId) {
      pending.push({
        jobId: job.id,
        invoiceLabel,
        post: async () => {
          const mercuryCustomerId = await mercuryCustomerIdFor(customer);
          const invoiceId = await createMercuryInvoice({
            referenceNumber: invoiceLabel,
            customer: mercuryCustomerId,
            effectiveDate: invoiceDate,
            dueDate,
            lines: invoiceLines(invoiceLabel, subtotal, tax),
          });
          await markJobMercuryArPosted(job.id, invoiceId, subtotal, tax);
        },
      });
    } else if (!arIsSynced(job, subtotal, tax)) {
      pending.push({
        jobId: job.id,
        invoiceLabel,
        post: async () => {
          await reconcileMercuryInvoiceLines(job.mercuryArEntryId!, invoiceDesiredLines(invoiceLabel, subtotal, tax));
          await recordJobMercuryArCorrection(job.id, subtotal, tax);
        },
      });
    }
  }

  const batch = pending.slice(0, limit);
  const succeeded: MercurySyncResult["succeeded"] = [];
  const errors: MercurySyncResult["errors"] = [];
  for (const item of batch) {
    try {
      await item.post();
      succeeded.push({ jobId: item.jobId, invoiceNumber: item.invoiceLabel });
    } catch (err) {
      errors.push({ jobId: item.jobId, invoiceNumber: item.invoiceLabel, message: err instanceof Error ? err.message : "Failed to post." });
    }
    await new Promise((resolve) => setTimeout(resolve, 350));
  }

  return { posted: succeeded.length, remaining: pending.length - batch.length, succeeded, errors };
}

export type CustomerSyncResult = {
  posted: number;
  remaining: number;
  succeeded: { customerId: number; customerName: string }[];
  errors: { customerId: number; customerName: string; message: string }[];
};

/**
 * Finds or creates a Mercury Invoicing customer record for every portal
 * customer that doesn't have one yet, regardless of whether they have any
 * billable jobs -- a proactive check, meant to be run ahead of invoicing so
 * a problem (most commonly a missing email, which Mercury requires) shows
 * up here, by name, instead of surfacing later buried in an invoice sync's
 * error list. Idempotent, same batching pattern as syncInvoicesToMercury.
 */
export async function syncCustomersToMercury(limit = 25): Promise<CustomerSyncResult> {
  const customers = await listCustomers();
  const pending = customers.filter((c) => !c.mercuryCustomerId);

  const batch = pending.slice(0, limit);
  const succeeded: CustomerSyncResult["succeeded"] = [];
  const errors: CustomerSyncResult["errors"] = [];
  for (const customer of batch) {
    const label = customerName(customer);
    try {
      const email = customer.emails[0];
      if (!email) throw new PortalError(`${label} has no email on file -- Mercury requires one to create its customer record.`, 400);
      const mercuryCustomerId = await findOrCreateMercuryCustomer(label, email);
      await setCustomerMercuryId(customer.id, mercuryCustomerId);
      succeeded.push({ customerId: customer.id, customerName: label });
    } catch (err) {
      errors.push({ customerId: customer.id, customerName: label, message: err instanceof Error ? err.message : "Failed to sync." });
    }
    await new Promise((resolve) => setTimeout(resolve, 350));
  }

  return { posted: succeeded.length, remaining: pending.length - batch.length, succeeded, errors };
}
