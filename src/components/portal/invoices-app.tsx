"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { InvoiceLedgerEntry, InvoiceLedgerStatus } from "@/lib/portal/invoices";
import { api } from "./api";

const count = new Intl.NumberFormat("en-US");
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

const STATUS_LABEL: Record<InvoiceLedgerStatus, string> = {
  open: "Open",
  overdue: "Overdue",
  paid: "Paid",
};

const STATUS_PILL: Record<InvoiceLedgerStatus, string> = {
  open: "low",
  overdue: "out",
  paid: "ok",
};

function fmtDate(value: string) {
  if (!value) return "";
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return value;
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function toCsv(rows: string[][]): string {
  const cell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return rows.map((r) => r.map(cell).join(",")).join("\r\n");
}

function downloadCsv(filename: string, rows: string[][]) {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8;" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function InvoicesApp({
  initialInvoices,
  loadError,
}: {
  initialInvoices: InvoiceLedgerEntry[];
  loadError: string;
}) {
  const [invoices, setInvoices] = useState(initialInvoices);
  const [error, setError] = useState(loadError);
  const [statusFilter, setStatusFilter] = useState<"all" | InvoiceLedgerStatus>("all");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const [syncHadErrors, setSyncHadErrors] = useState(false);
  const [syncingCustomers, setSyncingCustomers] = useState(false);
  const [customerSyncMessage, setCustomerSyncMessage] = useState("");
  const [customerSyncHadErrors, setCustomerSyncHadErrors] = useState(false);

  async function refresh() {
    setBusy(true);
    try {
      const res = await api<{ invoices: InvoiceLedgerEntry[] }>("GET", "/api/portal/invoices");
      setInvoices(res.invoices);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invoices couldn't be refreshed.");
    } finally {
      setBusy(false);
    }
  }

  /** Posts or corrects Mercury Books invoices in batches until none are left, then refreshes the ledger. */
  async function syncToMercury() {
    setSyncing(true);
    setSyncMessage("");
    setError("");
    let totalPosted = 0;
    const allErrors: { jobId: number; invoiceNumber: string; message: string }[] = [];
    try {
      for (let iterations = 0; iterations < 50; iterations++) {
        const res = await api<{ posted: number; remaining: number; errors: typeof allErrors }>(
          "POST",
          "/api/portal/invoices/sync-mercury",
        );
        totalPosted += res.posted;
        allErrors.push(...res.errors);
        if (res.remaining <= 0) break;
      }
      setSyncHadErrors(allErrors.length > 0);
      setSyncMessage(
        allErrors.length
          ? `Synced ${totalPosted} ${totalPosted === 1 ? "entry" : "entries"} in Mercury Books. ${allErrors.length} failed: ${allErrors
              .map((e) => `${e.invoiceNumber} (${e.message})`)
              .join("; ")}`
          : totalPosted
            ? `Synced ${totalPosted} ${totalPosted === 1 ? "entry" : "entries"} in Mercury Books.`
            : "Everything is already synced to Mercury Books.",
      );
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The Mercury sync couldn't be completed.");
    } finally {
      setSyncing(false);
    }
  }

  /** Checks every customer without a Mercury customer record yet and creates one, in batches, so problems (usually a missing email) surface here by name instead of buried in an invoice sync's error list. */
  async function syncCustomers() {
    setSyncingCustomers(true);
    setCustomerSyncMessage("");
    setError("");
    let totalPosted = 0;
    const allErrors: { customerId: number; customerName: string; message: string }[] = [];
    try {
      for (let iterations = 0; iterations < 50; iterations++) {
        const res = await api<{ posted: number; remaining: number; errors: typeof allErrors }>(
          "POST",
          "/api/portal/invoices/sync-mercury-customers",
        );
        totalPosted += res.posted;
        allErrors.push(...res.errors);
        if (res.remaining <= 0) break;
      }
      setCustomerSyncHadErrors(allErrors.length > 0);
      setCustomerSyncMessage(
        allErrors.length
          ? `Synced ${totalPosted} ${totalPosted === 1 ? "customer" : "customers"} to Mercury. ${allErrors.length} need attention: ${allErrors
              .map((e) => `${e.customerName} (${e.message})`)
              .join("; ")}`
          : totalPosted
            ? `Synced ${totalPosted} ${totalPosted === 1 ? "customer" : "customers"} to Mercury.`
            : "Every customer is already set up in Mercury.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "The customer sync couldn't be completed.");
    } finally {
      setSyncingCustomers(false);
    }
  }

  const customerOptions = useMemo(
    () => [...new Set(invoices.map((i) => i.customerName))].sort((a, b) => a.localeCompare(b)),
    [invoices],
  );
  const [customerFilter, setCustomerFilter] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (statusFilter !== "all" && inv.status !== statusFilter) return false;
      if (customerFilter && inv.customerName !== customerFilter) return false;
      if (!q) return true;
      return [inv.invoiceNumber, inv.customerName].join(" ").toLowerCase().includes(q);
    });
  }, [invoices, statusFilter, customerFilter, query]);

  const totals = useMemo(() => {
    const open = invoices.filter((i) => i.status === "open");
    const overdue = invoices.filter((i) => i.status === "overdue");
    const paid = invoices.filter((i) => i.status === "paid");
    const sum = (list: InvoiceLedgerEntry[], key: "total" | "balanceDue") => list.reduce((s, i) => s + i[key], 0);
    return {
      outstanding: sum(open, "balanceDue") + sum(overdue, "balanceDue"),
      openCount: open.length,
      overdueTotal: sum(overdue, "balanceDue"),
      overdueCount: overdue.length,
      paidTotal: sum(paid, "total"),
      paidCount: paid.length,
    };
  }, [invoices]);

  function exportCsv() {
    const rows = [
      ["Invoice #", "Customer", "Invoice date", "Due date", "Status", "Total", "Amount paid", "Balance due", "Mercury"],
      ...filtered.map((inv) => [
        inv.invoiceNumber,
        inv.customerName,
        inv.invoiceDate,
        inv.dueDate,
        STATUS_LABEL[inv.status],
        inv.total.toFixed(2),
        inv.amountPaid.toFixed(2),
        inv.balanceDue.toFixed(2),
        inv.mercurySynced ? "Synced" : "Pending",
      ]),
    ];
    downloadCsv(`invoices-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  }

  return (
    <div className="portal-crm">
      <div className="portal-title-row">
        <div>
          <span className="portal-eyebrow">Staff</span>
          <h1>Invoices &amp; Ledger</h1>
        </div>
        <span className="portal-row-actions">
          <button className="portal-btn" disabled={busy} onClick={() => void refresh()} type="button">
            {busy ? "Refreshing…" : "Refresh"}
          </button>
          <button className="portal-btn" onClick={exportCsv} type="button">Export CSV</button>
          <button className="portal-btn" disabled={syncingCustomers} onClick={() => void syncCustomers()} type="button">
            {syncingCustomers ? "Syncing…" : "Sync Customers to Mercury"}
          </button>
          <button className="portal-btn primary" disabled={syncing} onClick={() => void syncToMercury()} type="button">
            {syncing ? "Syncing…" : "Sync to Mercury"}
          </button>
        </span>
      </div>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}
      {customerSyncMessage ? <p className={`portal-msg ${customerSyncHadErrors ? "warn" : "ok"}`}>{customerSyncMessage}</p> : null}
      {syncMessage ? <p className={`portal-msg ${syncHadErrors ? "warn" : "ok"}`}>{syncMessage}</p> : null}

      <section aria-label="Totals" className="portal-summary">
        <div><span className="portal-eyebrow">Outstanding AR</span><strong>{money.format(totals.outstanding)}</strong></div>
        <div><span className="portal-eyebrow">Open invoices</span><strong>{count.format(totals.openCount)}</strong></div>
        <div><span className="portal-eyebrow">Overdue</span><strong className="warn">{money.format(totals.overdueTotal)}</strong></div>
        <div><span className="portal-eyebrow">Paid</span><strong>{money.format(totals.paidTotal)}</strong></div>
      </section>

      <div className="portal-toolbar">
        <input
          aria-label="Search invoices"
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search invoice # or customer…"
          type="search"
          value={query}
        />
        <select aria-label="Filter by status" onChange={(e) => setStatusFilter(e.target.value as "all" | InvoiceLedgerStatus)} value={statusFilter}>
          <option value="all">All statuses</option>
          <option value="open">Open</option>
          <option value="overdue">Overdue</option>
          <option value="paid">Paid</option>
        </select>
        <select aria-label="Filter by customer" onChange={(e) => setCustomerFilter(e.target.value)} value={customerFilter}>
          <option value="">All customers</option>
          {customerOptions.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </div>

      <p className="portal-hint">{count.format(filtered.length)} {filtered.length === 1 ? "invoice" : "invoices"}.</p>

      <div className="portal-table-wrap">
        <table className="portal-table">
          <thead>
            <tr>
              <th>Invoice #</th>
              <th>Customer</th>
              <th>Invoice date</th>
              <th>Due date</th>
              <th>Status</th>
              <th className="r">Total</th>
              <th className="r">Balance due</th>
              <th>Mercury</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {filtered.length ? (
              filtered.map((inv) => (
                <tr key={inv.jobId}>
                  <td>
                    <Link className="portal-link" href={`/portal/jobs?job=${inv.jobId}`}>{inv.invoiceNumber}</Link>
                  </td>
                  <td>{inv.customerName}</td>
                  <td>{fmtDate(inv.invoiceDate)}</td>
                  <td>{fmtDate(inv.dueDate)}</td>
                  <td><span className={`portal-pill ${STATUS_PILL[inv.status]}`}>{STATUS_LABEL[inv.status]}</span></td>
                  <td className="r">{money.format(inv.total)}</td>
                  <td className="r">{money.format(inv.balanceDue)}</td>
                  <td><span className={`portal-pill ${inv.mercurySynced ? "ok" : "warn"}`}>{inv.mercurySynced ? "Synced" : "Pending"}</span></td>
                  <td>
                    <a className="portal-link" href={`/api/portal/jobs/${inv.jobId}/invoice`} rel="noreferrer" target="_blank">
                      PDF
                    </a>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td className="portal-col-empty" colSpan={9}>No invoices match.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
