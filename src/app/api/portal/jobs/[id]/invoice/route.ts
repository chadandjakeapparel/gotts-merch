import { renderToBuffer } from "@react-pdf/renderer";
import { getSiteContent } from "@/lib/content";
import { getUser } from "@/lib/portal/auth";
import { getBusinessInfo } from "@/lib/portal/business-info";
import { getCustomer } from "@/lib/portal/customers";
import { int } from "@/lib/portal/http";
import { type InvoicePayment, InvoicePdfDocument } from "@/lib/portal/job-pdf";
import { getJob, jobBalanceDue, jobIsPaid, requestJobPayment } from "@/lib/portal/jobs";
import { can } from "@/lib/portal/permissions";

type Params = { params: Promise<{ id: string }> };

/** A printable, payable invoice for a job -- same line items as the sales order, with a Pay Now link to the most recent payment link (PayPal or Stripe) requested for it. */
export async function GET(request: Request, { params }: Params) {
  const user = await getUser();
  if (!user) return new Response("Your session has ended. Sign in again.", { status: 401 });
  if (user.role !== "staff") return new Response("Your account can't export invoices.", { status: 403 });
  if (!(await can(user, "jobs"))) return new Response("Your role doesn't have access to this area.", { status: 403 });

  const id = int((await params).id);
  const job = await getJob(id);
  if (!job) return new Response("That job no longer exists.", { status: 404 });
  if (!job.lineItems.length) return new Response("Add at least one line item before exporting.", { status: 400 });

  const [customer, business, site] = await Promise.all([
    job.customerId == null ? Promise.resolve(null) : getCustomer(job.customerId),
    getBusinessInfo(),
    getSiteContent(),
  ]);
  if (!customer) return new Response("This job has no customer to bill.", { status: 400 });

  const paidPayment = job.payments.find((p) => p.status === "paid");
  const balanceDue = jobBalanceDue(job);
  // Helcim has no checkout URL (it renders a modal on our own page instead) so it has nothing
  // embeddable in a PDF -- only consider a Stripe/PayPal pending link here. A pending link's amount
  // has to still match the current balance due, or it's stale (created before a payment settled, or
  // before the job's total changed) and would charge the wrong amount if reused.
  const pendingPayment = job.payments.find(
    (p) => p.status === "pending" && p.checkoutUrl && Math.abs(p.amount - balanceDue) < 0.005,
  );
  let payment: InvoicePayment;
  if (jobIsPaid(job)) {
    payment = { kind: "paid", paidAt: paidPayment?.paidAt || paidPayment?.createdAt || job.updatedAt };
  } else if (pendingPayment) {
    payment = { kind: "due", url: pendingPayment.checkoutUrl };
  } else {
    // Payment links expire after a while (Stripe: 24 hours; PayPal orders sooner); rather than exporting an invoice with no way to pay, request a fresh one on the spot.
    try {
      const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://gottsmerch.com").replace(/\/$/, "");
      const { url } = await requestJobPayment(job, customer, siteUrl, user.name || user.email, "paypal");
      payment = { kind: "due", url };
    } catch {
      payment = { kind: "none" };
    }
  }

  const buffer = await renderToBuffer(InvoicePdfDocument({ job, customer, business, logoUrl: site.logoUrl, payment }));
  const fileName = `Invoice-${job.invoiceNumber || job.id}.pdf`;
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${fileName}"`,
    },
  });
}
