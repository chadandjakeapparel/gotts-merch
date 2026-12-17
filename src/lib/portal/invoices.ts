import { listCustomers } from "./customers";
import {
  clearJobMercuryPaymentPosted,
  jobIsPaid,
  jobTotals,
  listJobs,
  markJobMercuryArPosted,
  markJobMercuryPaymentPosted,
  recordJobMercuryArCorrection,
  recordJobMercuryPaymentCorrection,
} from "./jobs";
import {
  deleteMercuryJournalEntry,
  MERCURY_LEDGERS,
  postMercuryJournalEntry,
  reconcileMercuryJournalEntry,
  type MercuryLineEntry,
} from "./mercury";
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
  paymentTerms: CustomerPaymentTerms;
  /** Whether this invoice's Mercury Books entries match its current amount and paid state -- false if never synced, if the invoice total changed since it was synced, or if a payment entry needs to be added/corrected/removed. */
  mercurySynced: boolean;
};

const customerName = (c: Pick<Customer, "kind" | "companyName" | "firstName" | "lastName">) =>
  c.kind === "company" ? c.companyName || "Unnamed company" : [c.firstName, c.lastName].filter(Boolean).join(" ") || "Unnamed customer";

/** Dollar-amount comparison tolerant of floating-point noise. */
const amountsEqual = (a: number, b: number) => Math.abs(a - b) < 0.005;

/** Whether the job's posted Mercury AR entry (if any) still matches its current subtotal/tax. */
function arIsSynced(job: Job, subtotal: number, tax: number): boolean {
  if (!job.mercuryArEntryId) return false;
  if (job.mercuryArSubtotal == null || job.mercuryArTax == null) return false;
  return amountsEqual(job.mercuryArSubtotal, subtotal) && amountsEqual(job.mercuryArTax, tax);
}

/** Whether the job's Mercury payment entry (if any) matches its current paid state/total: present and correct when paid, absent when not. */
function paymentIsSynced(job: Job, paid: boolean, total: number): boolean {
  if (!paid) return !job.mercuryPaymentEntryId;
  if (!job.mercuryPaymentEntryId || job.mercuryPaymentAmount == null) return false;
  return amountsEqual(job.mercuryPaymentAmount, total);
}

/** The AR-entry line entries Mercury should have for this invoice: Dr Accounts Receivable, Cr Sales Revenue (subtotal only), Cr Sales Tax Payable (tax only, omitted when there's no tax). */
function arLines(invoiceLabel: string, subtotal: number, tax: number): MercuryLineEntry[] {
  const lines: MercuryLineEntry[] = [
    { amount: subtotal + tax, debitCredit: "debit" as const, description: `Invoice ${invoiceLabel}`, ledgerId: MERCURY_LEDGERS.accountsReceivable },
    { amount: subtotal, debitCredit: "credit" as const, description: `Invoice ${invoiceLabel}`, ledgerId: MERCURY_LEDGERS.salesRevenue },
  ];
  if (tax > 0) {
    lines.push({ amount: tax, debitCredit: "credit" as const, description: `Sales tax - Invoice ${invoiceLabel}`, ledgerId: MERCURY_LEDGERS.salesTaxPayable });
  }
  return lines;
}

/** The desired AR-entry shape for reconciliation -- includes the Sales Tax Payable line even at $0 so a stale tax line gets removed if an invoice's tax drops to zero. */
function arDesiredLines(invoiceLabel: string, subtotal: number, tax: number) {
  return [
    { amount: subtotal + tax, debitCredit: "debit" as const, description: `Invoice ${invoiceLabel}`, ledgerId: MERCURY_LEDGERS.accountsReceivable },
    { amount: subtotal, debitCredit: "credit" as const, description: `Invoice ${invoiceLabel}`, ledgerId: MERCURY_LEDGERS.salesRevenue },
    { amount: tax, debitCredit: "credit" as const, description: `Sales tax - Invoice ${invoiceLabel}`, ledgerId: MERCURY_LEDGERS.salesTaxPayable },
  ];
}

/** The payment-entry line entries Mercury should have: Dr Checking ••1927, Cr Accounts Receivable. */
function paymentLines(invoiceLabel: string, total: number) {
  return [
    { amount: total, debitCredit: "debit" as const, description: `Payment for ${invoiceLabel}`, ledgerId: MERCURY_LEDGERS.bankChecking1927 },
    { amount: total, debitCredit: "credit" as const, description: `Payment for ${invoiceLabel}`, ledgerId: MERCURY_LEDGERS.accountsReceivable },
  ];
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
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

    const paid = jobIsPaid(job);
    const invoiceDate = job.createdAt.slice(0, 10);
    const dueDate = addDays(invoiceDate, TERMS_DAYS[customer.paymentTerms]);
    const status: InvoiceLedgerStatus = paid ? "paid" : dueDate < today ? "overdue" : "open";

    entries.push({
      jobId: job.id,
      invoiceNumber: job.invoiceNumber || `INV-${String(job.id).padStart(5, "0")}`,
      customerId: customer.id,
      customerName: customerName(customer),
      invoiceDate,
      dueDate,
      total,
      amountPaid: paid ? total : 0,
      balanceDue: paid ? 0 : total,
      status,
      paymentTerms: customer.paymentTerms,
      mercurySynced: arIsSynced(job, subtotal, tax) && paymentIsSynced(job, paid, total),
    });
  }

  return entries.sort((a, b) => (a.invoiceDate < b.invoiceDate ? 1 : a.invoiceDate > b.invoiceDate ? -1 : 0));
}

export type MercurySyncResult = {
  posted: number;
  remaining: number;
  errors: { jobId: number; invoiceNumber: string; message: string }[];
};

/**
 * Posts and keeps current the journal entries this ledger implies for
 * Mercury Books: Dr Accounts Receivable / Cr Sales Revenue (/ Cr Sales Tax
 * Payable, for the taxed portion) when an invoice is issued, and Dr
 * Checking ••1927 / Cr Accounts Receivable once it's paid. Idempotent and
 * self-correcting: a job's stored entry id plus the subtotal/tax/amount
 * actually posted means "already posted, as of this amount" -- so a job
 * whose total (or paid state) has since changed gets its existing Mercury
 * entry corrected in place (never re-posted as a duplicate), and a payment
 * entry for a job that's no longer marked paid gets deleted outright. Posts
 * at most `limit` changes per call (one at a time, with a short pause
 * between, well under Mercury's rate limit) so a single call can't outlast
 * a serverless function's time limit; call again while `remaining` is
 * nonzero.
 */
export async function syncInvoicesToMercury(limit = 15): Promise<MercurySyncResult> {
  const [jobs, customers] = await Promise.all([listJobs(), listCustomers()]);
  const customerById = new Map(customers.map((c) => [c.id, c]));

  type Posting = { jobId: number; invoiceLabel: string; post: () => Promise<void> };
  const pending: Posting[] = [];

  for (const job of jobs) {
    if (!job.customerId || !job.lineItems.length) continue;
    const customer = customerById.get(job.customerId);
    if (!customer) continue;
    const { subtotal, tax, total } = jobTotals(job);
    if (total <= 0) continue;

    const invoiceLabel = job.invoiceNumber || `INV-${String(job.id).padStart(5, "0")}`;
    const customerLabel = customerName(customer);

    if (!job.mercuryArEntryId) {
      pending.push({
        jobId: job.id,
        invoiceLabel,
        post: async () => {
          const invoiceDate = job.createdAt.slice(0, 10);
          const entryId = await postMercuryJournalEntry({
            datetime: `${invoiceDate}T00:00:00Z`,
            description: `Invoice ${invoiceLabel} - ${customerLabel}`,
            lineEntries: arLines(invoiceLabel, subtotal, tax),
          });
          await markJobMercuryArPosted(job.id, entryId, subtotal, tax);
        },
      });
    } else if (!arIsSynced(job, subtotal, tax)) {
      pending.push({
        jobId: job.id,
        invoiceLabel,
        post: async () => {
          await reconcileMercuryJournalEntry(job.mercuryArEntryId!, arDesiredLines(invoiceLabel, subtotal, tax));
          await recordJobMercuryArCorrection(job.id, subtotal, tax);
        },
      });
    }

    const paid = jobIsPaid(job);
    if (paid && !job.mercuryPaymentEntryId) {
      pending.push({
        jobId: job.id,
        invoiceLabel,
        post: async () => {
          const paidPayment = job.payments.find((p) => p.status === "paid");
          const paymentDate = (paidPayment?.paidAt || job.updatedAt).slice(0, 10);
          const entryId = await postMercuryJournalEntry({
            datetime: `${paymentDate}T00:00:00Z`,
            description: `Payment received - Invoice ${invoiceLabel} - ${customerLabel}`,
            lineEntries: paymentLines(invoiceLabel, total),
          });
          await markJobMercuryPaymentPosted(job.id, entryId, total);
        },
      });
    } else if (paid && job.mercuryPaymentEntryId && !paymentIsSynced(job, paid, total)) {
      pending.push({
        jobId: job.id,
        invoiceLabel,
        post: async () => {
          await reconcileMercuryJournalEntry(job.mercuryPaymentEntryId!, paymentLines(invoiceLabel, total));
          await recordJobMercuryPaymentCorrection(job.id, total);
        },
      });
    } else if (!paid && job.mercuryPaymentEntryId) {
      pending.push({
        jobId: job.id,
        invoiceLabel,
        post: async () => {
          await deleteMercuryJournalEntry(job.mercuryPaymentEntryId!);
          await clearJobMercuryPaymentPosted(job.id);
        },
      });
    }
  }

  const batch = pending.slice(0, limit);
  const errors: MercurySyncResult["errors"] = [];
  let posted = 0;
  for (const item of batch) {
    try {
      await item.post();
      posted++;
    } catch (err) {
      errors.push({ jobId: item.jobId, invoiceNumber: item.invoiceLabel, message: err instanceof Error ? err.message : "Failed to post." });
    }
    await new Promise((resolve) => setTimeout(resolve, 350));
  }

  return { posted, remaining: pending.length - batch.length, errors };
}
