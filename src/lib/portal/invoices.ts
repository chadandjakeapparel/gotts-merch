import { listCustomers } from "./customers";
import { listJobs } from "./jobs";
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
    });
  }

  return entries.sort((a, b) => (a.invoiceDate < b.invoiceDate ? 1 : a.invoiceDate > b.invoiceDate ? -1 : 0));
}
