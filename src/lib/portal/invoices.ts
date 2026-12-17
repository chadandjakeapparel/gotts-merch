import { listCustomers } from "./customers";
import { listJobs, markJobMercuryArPosted, markJobMercuryPaymentPosted } from "./jobs";
import { MERCURY_LEDGERS, postMercuryJournalEntry } from "./mercury";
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
  /** Whether this invoice's Mercury Books entries are fully posted for its current state (the invoice entry always; the payment entry too, once paid). */
  mercurySynced: boolean;
};

/** Same shape as jobTotals() in jobs.ts -- recomputed here so this stays a self-contained read model over Jobs + Customers. */
function jobTotal(job: Job): number {
  const subtotal = job.lineItems.reduce((sum, li) => sum + li.quantity * li.unitPrice, 0);
  const taxableSubtotal = job.lineItems.filter((li) => li.taxable).reduce((sum, li) => sum + li.quantity * li.unitPrice, 0);
  const tax = Math.round(taxableSubtotal * (job.taxRate / 100) * 100) / 100;
  return subtotal + tax;
}

/** Same shape as jobIsPaid() in jobs.ts. */
function jobIsPaid(job: Pick<Job, "payments" | "paymentOverride">): boolean {
  if (job.paymentOverride === "paid") return true;
  if (job.paymentOverride === "not_paid") return false;
  return job.payments.some((p) => p.status === "paid");
}

const customerName = (c: Pick<Customer, "kind" | "companyName" | "firstName" | "lastName">) =>
  c.kind === "company" ? c.companyName || "Unnamed company" : [c.firstName, c.lastName].filter(Boolean).join(" ") || "Unnamed customer";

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
    const total = jobTotal(job);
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
      mercurySynced: Boolean(job.mercuryArEntryId) && (!paid || Boolean(job.mercuryPaymentEntryId)),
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
 * Posts the two journal entries this ledger implies for Mercury Books: Dr
 * Accounts Receivable / Cr Sales Revenue when an invoice is issued, and Dr
 * Checking ••1927 / Cr Accounts Receivable once it's paid. Idempotent --
 * each job's stored entry id means "already posted," so this can be
 * re-run freely to pick up new or newly-paid invoices, or to resume after
 * a timeout. Posts at most `limit` entries per call (one at a time, with a
 * short pause between, well under Mercury's rate limit) so a single call
 * can't outlast a serverless function's time limit; call again while
 * `remaining` is nonzero.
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
    const total = jobTotal(job);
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
            lineEntries: [
              { amount: total, debitCredit: "debit", description: `Invoice ${invoiceLabel}`, ledgerId: MERCURY_LEDGERS.accountsReceivable },
              { amount: total, debitCredit: "credit", description: `Invoice ${invoiceLabel}`, ledgerId: MERCURY_LEDGERS.salesRevenue },
            ],
          });
          await markJobMercuryArPosted(job.id, entryId);
        },
      });
    }

    if (jobIsPaid(job) && !job.mercuryPaymentEntryId) {
      pending.push({
        jobId: job.id,
        invoiceLabel,
        post: async () => {
          const paidPayment = job.payments.find((p) => p.status === "paid");
          const paymentDate = (paidPayment?.paidAt || job.updatedAt).slice(0, 10);
          const entryId = await postMercuryJournalEntry({
            datetime: `${paymentDate}T00:00:00Z`,
            description: `Payment received - Invoice ${invoiceLabel} - ${customerLabel}`,
            lineEntries: [
              { amount: total, debitCredit: "debit", description: `Payment for ${invoiceLabel}`, ledgerId: MERCURY_LEDGERS.bankChecking1927 },
              { amount: total, debitCredit: "credit", description: `Payment for ${invoiceLabel}`, ledgerId: MERCURY_LEDGERS.accountsReceivable },
            ],
          });
          await markJobMercuryPaymentPosted(job.id, entryId);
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
