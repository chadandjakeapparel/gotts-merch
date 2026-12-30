"use client";

import Link from "next/link";
import { Fragment, useMemo, useState } from "react";
import type { AuditEntry } from "@/lib/portal/audit";
import type { InvoiceLedgerEntry, InvoiceLedgerStatus } from "@/lib/portal/invoices";
import { api } from "./api";

type SyncLogItem = { invoiceNumber?: string; customerName?: string; message?: string };
type SyncLogMeta = { succeeded?: SyncLogItem[]; errors?: SyncLogItem[] };

const SYNC_LOG_ACTION_LABEL: Record<string, string> = {
  "mercury.sync_invoices": "Invoices",
  "mercury.sync_customers": "Customers",
};

function syncLogItemLabel(item: SyncLogItem): string {
  return item.invoiceNumber || item.customerName || "";
}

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

const AGING_BUCKETS = ["current", "1-30", "31-60", "61-90", "90+"] as const;
type AgingBucket = (typeof AGING_BUCKETS)[number];
const AGING_BUCKET_LABEL: Record<AgingBucket, string> = {
  current: "Current",
  "1-30": "1-30 Days",
  "31-60": "31-60 Days",
  "61-90": "61-90 Days",
  "90+": "90+ Days",
};

/** Which aging bucket an invoice falls into, from its due date against today -- both "YYYY-MM-DD", so string/date math stays simple. */
function agingBucketFor(dueDate: string, today: string): AgingBucket {
  if (dueDate >= today) return "current";
  const daysLate = Math.round((new Date(today).getTime() - new Date(dueDate).getTime()) / 86400000);
  if (daysLate <= 30) return "1-30";
  if (daysLate <= 60) return "31-60";
  if (daysLate <= 90) return "61-90";
  return "90+";
}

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
  initialSyncLog,
  loadError,
}: {
  initialInvoices: InvoiceLedgerEntry[];
  initialSyncLog: AuditEntry[];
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
  const [syncLog, setSyncLog] = useState(initialSyncLog);
  const [logError, setLogError] = useState("");
  const [logExpanded, setLogExpanded] = useState<number | null>(null);
  const [logFrom, setLogFrom] = useState(() => new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));
  const [logTo, setLogTo] = useState(() => new Date().toISOString().slice(0, 10));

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

  async function refreshLog() {
    try {
      const res = await api<{ entries: AuditEntry[] }>("GET", "/api/portal/invoices/sync-log");
      setSyncLog(res.entries);
      setLogError("");
    } catch (err) {
      setLogError(err instanceof Error ? err.message : "The sync log couldn't be refreshed.");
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
      await refreshLog();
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
      await refreshLog();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The customer sync couldn't be completed.");
    } finally {
      setSyncingCustomers(false);
    }
  }

  const [view, setView] = useState<"invoices" | "aging" | "sync-log">("invoices");

  const customerOptions = useMemo(
    () => [...new Set(invoices.map((i) => i.customerName))].sort((a, b) => a.localeCompare(b)),
    [invoices],
  );
  const [customerFilter, setCustomerFilter] = useState("");

  /** Filters the invoice list to just this customer and switches back to it -- the aging report's "press into a customer" drill-down. */
  function drillIntoCustomer(name: string) {
    setCustomerFilter(name);
    setView("invoices");
  }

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
        STATUS_LABEL[inv.status] + (inv.partiallyPaid ? " (Partial)" : ""),
        inv.total.toFixed(2),
        inv.amountPaid.toFixed(2),
        inv.balanceDue.toFixed(2),
        inv.mercurySynced ? "Synced" : "Pending",
      ]),
    ];
    downloadCsv(`invoices-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  }

  /** Every unpaid invoice's balance, bucketed by how overdue its due date is and summed per customer. */
  const agingReport = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const byCustomer = new Map<string, Record<AgingBucket, number>>();
    for (const inv of invoices) {
      if (inv.status === "paid" || inv.balanceDue <= 0) continue;
      const bucket = agingBucketFor(inv.dueDate, today);
      const row = byCustomer.get(inv.customerName) || { current: 0, "1-30": 0, "31-60": 0, "61-90": 0, "90+": 0 };
      row[bucket] += inv.balanceDue;
      byCustomer.set(inv.customerName, row);
    }
    return [...byCustomer.entries()]
      .map(([customerName, buckets]) => ({ customerName, buckets, total: AGING_BUCKETS.reduce((s, b) => s + buckets[b], 0) }))
      .sort((a, b) => b.total - a.total);
  }, [invoices]);

  const agingTotals = useMemo(() => {
    const totals: Record<AgingBucket, number> = { current: 0, "1-30": 0, "31-60": 0, "61-90": 0, "90+": 0 };
    for (const row of agingReport) for (const b of AGING_BUCKETS) totals[b] += row.buckets[b];
    return totals;
  }, [agingReport]);

  const agingGrandTotal = AGING_BUCKETS.reduce((s, b) => s + agingTotals[b], 0);

  function exportAgingCsv() {
    const rows = [
      ["Customer", ...AGING_BUCKETS.map((b) => AGING_BUCKET_LABEL[b]), "Total"],
      ...agingReport.map((r) => [r.customerName, ...AGING_BUCKETS.map((b) => r.buckets[b].toFixed(2)), r.total.toFixed(2)]),
      ["Total", ...AGING_BUCKETS.map((b) => agingTotals[b].toFixed(2)), agingGrandTotal.toFixed(2)],
    ];
    downloadCsv(`aging-report-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  }

  /** Every logged sync run (both Mercury buttons on this page) within the picked date range, newest first. */
  const filteredLog = useMemo(() => {
    return syncLog.filter((e) => {
      const day = e.createdAt.slice(0, 10);
      if (logFrom && day < logFrom) return false;
      if (logTo && day > logTo) return false;
      return true;
    });
  }, [syncLog, logFrom, logTo]);

  function exportLogCsv() {
    const rows: string[][] = [["Date", "Type", "Run by", "Item", "Result", "Reason"]];
    for (const entry of filteredLog) {
      const meta = entry.meta as SyncLogMeta;
      const type = SYNC_LOG_ACTION_LABEL[entry.action] || entry.action;
      const when = new Date(entry.createdAt).toLocaleString("en-US");
      for (const item of meta.succeeded || []) {
        rows.push([when, type, entry.actorLabel, syncLogItemLabel(item), "Synced", ""]);
      }
      for (const item of meta.errors || []) {
        rows.push([when, type, entry.actorLabel, syncLogItemLabel(item), "Failed", item.message || ""]);
      }
      if (!(meta.succeeded || []).length && !(meta.errors || []).length) {
        rows.push([when, type, entry.actorLabel, "", "Nothing to sync", ""]);
      }
    }
    downloadCsv(`mercury-sync-log-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  }

  return (
    <div className="portal-crm">
      <div className="portal-title-row">
        <div>
          <span className="portal-eyebrow">Staff</span>
          <h1>Finance</h1>
        </div>
        <span className="portal-row-actions">
          <button className="portal-btn" disabled={busy} onClick={() => void refresh()} type="button">
            {busy ? "Refreshing…" : "Refresh"}
          </button>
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

      <div className="portal-row-actions">
        <button className={`portal-btn ${view === "invoices" ? "primary" : ""}`} onClick={() => setView("invoices")} type="button">
          Invoices
        </button>
        <button className={`portal-btn ${view === "aging" ? "primary" : ""}`} onClick={() => setView("aging")} type="button">
          Aging Report
        </button>
        <button className={`portal-btn ${view === "sync-log" ? "primary" : ""}`} onClick={() => setView("sync-log")} type="button">
          Sync Log
        </button>
      </div>

      {view === "invoices" ? (
        <>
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
            <button className="portal-btn" onClick={exportCsv} type="button">Export CSV</button>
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
                      <td>
                        <button className="portal-link" onClick={() => drillIntoCustomer(inv.customerName)} type="button">
                          {inv.customerName}
                        </button>
                      </td>
                      <td>{fmtDate(inv.invoiceDate)}</td>
                      <td>{fmtDate(inv.dueDate)}</td>
                      <td>
                        <span className={`portal-pill ${STATUS_PILL[inv.status]}`}>{STATUS_LABEL[inv.status]}</span>
                        {inv.partiallyPaid ? <span className="portal-pill warn">Partial</span> : null}
                      </td>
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
        </>
      ) : view === "aging" ? (
        <>
          <div className="portal-row-actions">
            <button className="portal-btn" onClick={exportAgingCsv} type="button">Export CSV</button>
          </div>

          <p className="portal-hint">
            Every open or overdue invoice&apos;s balance, grouped by customer. Click a customer to see their open invoices.
          </p>

          <div className="portal-table-wrap">
            <table className="portal-table">
              <thead>
                <tr>
                  <th>Customer</th>
                  {AGING_BUCKETS.map((b) => <th className="r" key={b}>{AGING_BUCKET_LABEL[b]}</th>)}
                  <th className="r">Total</th>
                </tr>
              </thead>
              <tbody>
                {agingReport.length ? (
                  agingReport.map((row) => (
                    <tr key={row.customerName}>
                      <td>
                        <button className="portal-link" onClick={() => drillIntoCustomer(row.customerName)} type="button">
                          {row.customerName}
                        </button>
                      </td>
                      {AGING_BUCKETS.map((b) => (
                        <td className="r" key={b}>{row.buckets[b] ? money.format(row.buckets[b]) : ""}</td>
                      ))}
                      <td className="r"><strong>{money.format(row.total)}</strong></td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td className="portal-col-empty" colSpan={AGING_BUCKETS.length + 2}>Nothing outstanding.</td>
                  </tr>
                )}
              </tbody>
              {agingReport.length ? (
                <tfoot>
                  <tr>
                    <td><strong>Total</strong></td>
                    {AGING_BUCKETS.map((b) => <td className="r" key={b}><strong>{money.format(agingTotals[b])}</strong></td>)}
                    <td className="r"><strong>{money.format(agingGrandTotal)}</strong></td>
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>
        </>
      ) : (
        <>
          {logError ? <p className="portal-msg err" role="alert">{logError}</p> : null}
          <div className="portal-toolbar">
            <input aria-label="Synced after" onChange={(e) => setLogFrom(e.target.value)} type="date" value={logFrom} />
            <input aria-label="Synced before" onChange={(e) => setLogTo(e.target.value)} type="date" value={logTo} />
            <button className="portal-btn" onClick={exportLogCsv} type="button">Export CSV</button>
          </div>

          <p className="portal-hint">
            Every run of the Mercury sync buttons on this page, with what synced, what failed, and why. Click a run to see the detail.
          </p>

          <div className="portal-table-wrap">
            <table className="portal-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Type</th>
                  <th>Run by</th>
                  <th className="r">Synced</th>
                  <th className="r">Failed</th>
                </tr>
              </thead>
              <tbody>
                {filteredLog.length ? (
                  filteredLog.map((entry) => {
                    const meta = entry.meta as SyncLogMeta;
                    const succeeded = meta.succeeded || [];
                    const errors = meta.errors || [];
                    const isOpen = logExpanded === entry.id;
                    return (
                      <Fragment key={entry.id}>
                        <tr>
                          <td>
                            <button className="portal-link" onClick={() => setLogExpanded(isOpen ? null : entry.id)} type="button">
                              {new Date(entry.createdAt).toLocaleString("en-US")}
                            </button>
                          </td>
                          <td>{SYNC_LOG_ACTION_LABEL[entry.action] || entry.action}</td>
                          <td>{entry.actorLabel}</td>
                          <td className="r">{count.format(succeeded.length)}</td>
                          <td className="r">{errors.length ? <span className="portal-pill warn">{count.format(errors.length)}</span> : "0"}</td>
                        </tr>
                        {isOpen ? (
                          <tr>
                            <td colSpan={5}>
                              {succeeded.length || errors.length ? (
                                <table className="portal-table">
                                  <thead>
                                    <tr>
                                      <th>Item</th>
                                      <th>Result</th>
                                      <th>Reason</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {succeeded.map((item, i) => (
                                      <tr key={`ok-${i}`}>
                                        <td>{syncLogItemLabel(item)}</td>
                                        <td><span className="portal-pill ok">Synced</span></td>
                                        <td></td>
                                      </tr>
                                    ))}
                                    {errors.map((item, i) => (
                                      <tr key={`err-${i}`}>
                                        <td>{syncLogItemLabel(item)}</td>
                                        <td><span className="portal-pill out">Failed</span></td>
                                        <td>{item.message}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              ) : (
                                <p className="portal-muted">Nothing needed to sync.</p>
                              )}
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })
                ) : (
                  <tr>
                    <td className="portal-col-empty" colSpan={5}>No sync runs in this date range.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
