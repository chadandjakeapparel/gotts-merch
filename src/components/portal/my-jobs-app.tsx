"use client";

import { useState } from "react";
import { carrierTrackingUrl } from "@/lib/portal/shipping";
import type { Job, JobStatus } from "@/lib/portal/types";

const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const count = new Intl.NumberFormat("en-US");

// jobs.ts can't be imported here -- it pulls in the postgres client, which isn't safe for the browser bundle.
const JOB_STATUS_LABEL: Record<JobStatus, string> = {
  pending: "Pending",
  in_production: "In Production",
  ready: "Ready to Ship/Pickup",
  delivered: "Delivered",
};

function fmtDate(value: string) {
  if (!value) return "";
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export type InvoicedJob = {
  job: Job;
  dueDate: string;
  status: "open" | "overdue" | "paid";
  payLink: string;
  total: number;
  amountPaid: number;
  balanceDue: number;
};

function matches(job: Job, q: string) {
  if (!q) return true;
  return [job.jobName, job.poNumbers, job.invoiceNumber, job.salesOrderNumber].some((v) => v.toLowerCase().includes(q));
}

function ShipmentList({ job }: { job: Job }) {
  if (!job.shipments.length) return null;
  return (
    <ul className="portal-payment-list">
      {job.shipments.map((s) => {
        const url = carrierTrackingUrl(s.carrier, s.trackingNumber);
        return (
          <li key={s.id}>
            <div className="portal-payment-meta">
              <span className="portal-pill ok">{s.carrier || "Unknown carrier"}</span>
              <span className="portal-muted small">
                {url ? (
                  <a href={url} rel="noreferrer" target="_blank">{s.trackingNumber}</a>
                ) : (
                  s.trackingNumber
                )}
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function OpenJobCard({ job }: { job: Job }) {
  return (
    <div className="portal-card static">
      <div className="portal-card-head">
        <h4>{job.jobName || "Untitled job"}</h4>
        <span className={`portal-pill ${job.status === "ready" ? "ok" : "warn"}`}>{JOB_STATUS_LABEL[job.status]}</span>
      </div>
      <div className="portal-card-meta">
        <span className="portal-muted">{job.inHandDate ? `In hand ${fmtDate(job.inHandDate)}` : "No in-hand date set"}</span>
        {job.poNumbers ? <span className="portal-muted small">PO {job.poNumbers}</span> : null}
      </div>
      <div className="portal-card-foot">
        <span className="portal-muted">{job.decorationType || "No decoration set"}</span>
        {job.quantity ? <span>{count.format(job.quantity)} pcs</span> : null}
      </div>
      <ShipmentList job={job} />
    </div>
  );
}

function InvoicedJobCard({ entry }: { entry: InvoicedJob }) {
  const { job, status, dueDate, payLink, total, amountPaid: paid, balanceDue: balance } = entry;
  return (
    <div className="portal-card static">
      <div className="portal-card-head">
        <h4>Invoice {job.invoiceNumber || `INV-${String(job.id).padStart(5, "0")}`}</h4>
        <span className="portal-card-total">{currency.format(total)}</span>
      </div>
      <p className="portal-card-jobname">{job.jobName || "Untitled job"}</p>
      <div className="portal-card-meta">
        <span className="portal-muted">Due {fmtDate(dueDate)}</span>
        <span className={`portal-pill ${status === "paid" ? "ok" : status === "overdue" ? "out" : "warn"}`}>
          {status === "paid" ? "Paid" : status === "overdue" ? "Overdue" : "Open"}
        </span>
      </div>
      <div className="portal-card-foot">
        <span className="portal-muted">
          {balance > 0 ? (paid > 0 ? `${currency.format(paid)} paid · ${currency.format(balance)} due` : `${currency.format(balance)} due`) : "Paid in full"}
        </span>
        {balance > 0 ? (
          <a className="portal-btn primary small" href={payLink}>Pay now</a>
        ) : null}
      </div>
      <ShipmentList job={job} />
    </div>
  );
}

/** A client login's own jobs: what's still in progress, and every invoice sent to them, each with its shipping/tracking. */
export function MyJobsApp({ openJobs, invoicedJobs }: { openJobs: Job[]; invoicedJobs: InvoicedJob[] }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const filteredOpen = openJobs.filter((j) => matches(j, q));
  const filteredInvoiced = invoicedJobs.filter((e) => matches(e.job, q));

  return (
    <div className="portal-crm">
      <div className="portal-title-row">
        <div>
          <span className="portal-eyebrow">Your account</span>
          <h1>My jobs</h1>
          <p className="portal-hint">Everything currently in progress, and every invoice we&apos;ve sent you, with shipping and tracking for each.</p>
        </div>
      </div>

      <div className="portal-toolbar">
        <input
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search job name, PO or invoice number"
          type="search"
          value={query}
        />
      </div>

      <div className="portal-panel">
        <div className="portal-panel-head"><h2>Open jobs ({count.format(filteredOpen.length)})</h2></div>
        {filteredOpen.length ? (
          <div className="portal-cards">
            {filteredOpen.map((j) => <OpenJobCard job={j} key={j.id} />)}
          </div>
        ) : (
          <p className="portal-muted">Nothing in progress right now.</p>
        )}
      </div>

      <div className="portal-panel">
        <div className="portal-panel-head"><h2>Invoiced jobs ({count.format(filteredInvoiced.length)})</h2></div>
        {filteredInvoiced.length ? (
          <div className="portal-cards">
            {filteredInvoiced.map((e) => <InvoicedJobCard entry={e} key={e.job.id} />)}
          </div>
        ) : (
          <p className="portal-muted">No invoices yet.</p>
        )}
      </div>
    </div>
  );
}
