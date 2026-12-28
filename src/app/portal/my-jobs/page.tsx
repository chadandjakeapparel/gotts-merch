import Link from "next/link";
import type { InvoicedJob } from "@/components/portal/my-jobs-app";
import { MyJobsApp } from "@/components/portal/my-jobs-app";
import { PortalHeader } from "@/components/portal/portal-header";
import { getCustomersForClientIds } from "@/lib/portal/customers";
import { invoiceDueDate } from "@/lib/portal/invoices";
import { getOrCreateInvoiceToken, jobAmountPaid, jobBalanceDue, jobPaymentState, jobTotals, listJobsForCustomerIds } from "@/lib/portal/jobs";
import { requireUser, toViewer } from "@/lib/portal/session";

export const dynamic = "force-dynamic";

export default async function MyJobsPage() {
  const user = await requireUser();
  const viewer = await toViewer(user);

  if (user.role === "staff") {
    return (
      <div className="portal">
        <PortalHeader current="my-jobs" viewer={viewer} />
        <main className="portal-main narrow">
          <section className="portal-panel portal-empty">
            <h1>My jobs</h1>
            <p className="portal-muted">This is the client-facing view. Staff manage jobs from the Job Board.</p>
            <Link className="portal-btn primary" href="/portal/jobs">Go to Job Board</Link>
          </section>
        </main>
      </div>
    );
  }

  let openJobs: Awaited<ReturnType<typeof listJobsForCustomerIds>> = [];
  let invoicedJobs: InvoicedJob[] = [];
  let loadError = "";
  try {
    const customers = await getCustomersForClientIds(user.clientIds);
    const customerById = new Map(customers.map((c) => [c.id, c]));
    const jobs = await listJobsForCustomerIds(customers.map((c) => c.id));

    openJobs = jobs.filter((j) => j.status !== "delivered");

    const today = new Date().toISOString().slice(0, 10);
    const invoiced = jobs.filter((j) => j.customerId && j.lineItems.length && jobTotals(j).total > 0);
    invoicedJobs = await Promise.all(
      invoiced.map(async (job) => {
        const customer = customerById.get(job.customerId!);
        const dueDate = invoiceDueDate(job.createdAt.slice(0, 10), customer?.paymentTerms ?? "due_on_receipt");
        const paid = jobPaymentState(job) === "paid";
        const status: InvoicedJob["status"] = paid ? "paid" : dueDate < today ? "overdue" : "open";
        const token = await getOrCreateInvoiceToken(job.id);
        return {
          job,
          dueDate,
          status,
          payLink: `/invoice/${token}`,
          total: jobTotals(job).total,
          amountPaid: jobAmountPaid(job),
          balanceDue: jobBalanceDue(job),
        };
      }),
    );
  } catch (error) {
    console.error("[portal]", error);
    loadError = "Your jobs couldn't be loaded. Refresh the page to try again.";
  }

  return (
    <div className="portal">
      <PortalHeader current="my-jobs" viewer={viewer} />
      <main className="portal-main">
        {loadError ? <p className="portal-msg err" role="alert">{loadError}</p> : null}
        <MyJobsApp invoicedJobs={invoicedJobs} openJobs={openJobs} />
      </main>
    </div>
  );
}
