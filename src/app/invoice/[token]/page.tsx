import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { InvoicePay } from "@/components/invoice-pay";
import { getSiteContent } from "@/lib/content";
import { getBusinessInfo, type BusinessAddress } from "@/lib/portal/business-info";
import { getCustomer } from "@/lib/portal/customers";
import { getJobByInvoiceToken, jobAmountPaid, jobBalanceDue, jobPaymentState, jobTotals } from "@/lib/portal/jobs";
import { enabledProviders, getPaymentProcessorSettings } from "@/lib/portal/payment-settings";
import type { Address, Customer } from "@/lib/portal/types";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ token: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const content = await getSiteContent();
  return {
    title: `Invoice | ${content.brandName}`,
    robots: { index: false, follow: false },
  };
}

const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

function addressLines(a: BusinessAddress | Address): string[] {
  const cityStateZip = [a.city, a.state].filter(Boolean).join(", ") + (a.zip ? ` ${a.zip}` : "");
  return [a.line1, a.line2, cityStateZip].filter(Boolean);
}

function customerName(c: Customer) {
  return (c.kind === "company" ? c.companyName : [c.firstName, c.lastName].filter(Boolean).join(" ")) || "Customer";
}

function fmtDate(value: string) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export default async function InvoicePage({ params }: Params) {
  const { token } = await params;
  const job = await getJobByInvoiceToken(token);
  if (!job) notFound();

  const customer = job.customerId == null ? null : await getCustomer(job.customerId);
  const business = await getBusinessInfo();
  const providers = enabledProviders(await getPaymentProcessorSettings());
  const { subtotal, tax, total } = jobTotals(job);
  const paymentState = jobPaymentState(job);
  const paid = paymentState === "paid";
  const balanceDue = jobBalanceDue(job);
  const paidPayment = job.payments.find((p) => p.status === "paid");
  const paidAt = paidPayment?.paidAt || paidPayment?.createdAt || job.updatedAt;
  const label = job.salesOrderNumber ? `Sales Order ${job.salesOrderNumber}` : job.jobName || `Job #${job.id}`;

  return (
    <section className="gm-doc-page">
      <div className="gm-container gm-invoice">
        <div className="gm-invoice__header">
          <div>
            <p className="gm-eyebrow">Invoice</p>
            <h1>{label}</h1>
            {job.invoiceNumber ? <p className="gm-invoice__muted">Invoice #{job.invoiceNumber}</p> : null}
          </div>
          <div className="gm-invoice__business">
            <strong>{business.businessName || "Gotts Merch"}</strong>
            {addressLines(business.address).map((line) => (
              <span key={line}>{line}</span>
            ))}
            {business.phone ? <span>{business.phone}</span> : null}
            {business.email ? <span>{business.email}</span> : null}
          </div>
        </div>

        {customer ? (
          <div className="gm-invoice__billto">
            <span className="gm-invoice__label">Bill To</span>
            <strong>{customerName(customer)}</strong>
            {addressLines(customer.billingAddress).map((line) => (
              <span key={line}>{line}</span>
            ))}
          </div>
        ) : null}

        <table className="gm-invoice__table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Qty</th>
              <th>Unit Price</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {job.lineItems.map((li) => (
              <tr key={li.id}>
                <td>
                  <strong>{li.itemName || "Item"}</strong>
                  {[li.color, li.size, li.description].filter(Boolean).join(" · ") ? (
                    <span className="gm-invoice__muted">{[li.color, li.size, li.description].filter(Boolean).join(" · ")}</span>
                  ) : null}
                </td>
                <td>{li.quantity}</td>
                <td>{currency.format(li.unitPrice)}</td>
                <td>{currency.format(li.quantity * li.unitPrice)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="gm-invoice__totals">
          <div>
            <span>Subtotal</span>
            <span>{currency.format(subtotal)}</span>
          </div>
          {tax > 0 ? (
            <div>
              <span>Sales tax</span>
              <span>{currency.format(tax)}</span>
            </div>
          ) : null}
          <div className="gm-invoice__total">
            <span>Total</span>
            <span>{currency.format(total)}</span>
          </div>
        </div>

        <div className="gm-invoice__action">
          {paid ? (
            <p className="gm-invoice__paid">Paid{paidAt ? ` on ${fmtDate(paidAt)}` : ""} -- thank you!</p>
          ) : total > 0 ? (
            <>
              {paymentState === "partial" ? (
                <p className="gm-invoice__muted">
                  {currency.format(jobAmountPaid(job))} received so far -- {currency.format(balanceDue)} still due.
                </p>
              ) : null}
              <InvoicePay enabledProviders={providers} token={token} />
            </>
          ) : (
            <p className="gm-invoice__muted">Nothing due on this invoice yet.</p>
          )}
        </div>
      </div>
    </section>
  );
}
