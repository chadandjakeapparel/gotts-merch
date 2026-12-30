"use client";

import { Fragment, useMemo, useState } from "react";
import type { AccountsPayableVendor } from "@/lib/portal/bills";
import { api } from "./api";

const count = new Intl.NumberFormat("en-US");
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

const AGING_BUCKETS = ["current", "days1to30", "days31to60", "days61to90", "days90plus"] as const;
type AgingBucket = (typeof AGING_BUCKETS)[number];
const AGING_BUCKET_LABEL: Record<AgingBucket, string> = {
  current: "Current",
  days1to30: "1-30 Days",
  days31to60: "31-60 Days",
  days61to90: "61-90 Days",
  days90plus: "90+ Days",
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

export function AccountsPayableApp({
  initialVendors,
  loadError,
}: {
  initialVendors: AccountsPayableVendor[];
  loadError: string;
}) {
  const [vendors, setVendors] = useState(initialVendors);
  const [error, setError] = useState(loadError);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  const vendorKey = (v: AccountsPayableVendor) => (v.vendorId == null ? `name:${v.vendorName}` : `id:${v.vendorId}`);

  async function refresh() {
    setBusy(true);
    try {
      const res = await api<{ vendors: AccountsPayableVendor[] }>("GET", "/api/portal/accounts-payable");
      setVendors(res.vendors);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Accounts payable couldn't be refreshed.");
    } finally {
      setBusy(false);
    }
  }

  const totals = useMemo(() => {
    const t: Record<AgingBucket, number> = { current: 0, days1to30: 0, days31to60: 0, days61to90: 0, days90plus: 0 };
    let grandTotal = 0;
    for (const v of vendors) {
      for (const b of AGING_BUCKETS) t[b] += v[b];
      grandTotal += v.openTotal;
    }
    return { buckets: t, grandTotal, overdue: grandTotal - t.current };
  }, [vendors]);

  function exportCsv() {
    const rows = [
      ["Vendor", ...AGING_BUCKETS.map((b) => AGING_BUCKET_LABEL[b]), "Total"],
      ...vendors.map((v) => [v.vendorName, ...AGING_BUCKETS.map((b) => v[b].toFixed(2)), v.openTotal.toFixed(2)]),
      ["Total", ...AGING_BUCKETS.map((b) => totals.buckets[b].toFixed(2)), totals.grandTotal.toFixed(2)],
    ];
    downloadCsv(`accounts-payable-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  }

  return (
    <div className="portal-crm">
      <div className="portal-title-row">
        <div>
          <span className="portal-eyebrow">Staff</span>
          <h1>Accounts Payable</h1>
        </div>
        <span className="portal-row-actions">
          <button className="portal-btn" disabled={busy} onClick={() => void refresh()} type="button">
            {busy ? "Refreshing…" : "Refresh"}
          </button>
          <button className="portal-btn" onClick={exportCsv} type="button">Export CSV</button>
        </span>
      </div>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}

      <section aria-label="Totals" className="portal-summary">
        <div><span className="portal-eyebrow">Total payable</span><strong>{money.format(totals.grandTotal)}</strong></div>
        <div><span className="portal-eyebrow">Vendors owed</span><strong>{count.format(vendors.length)}</strong></div>
        <div><span className="portal-eyebrow">Overdue</span><strong className="warn">{money.format(totals.overdue)}</strong></div>
        <div><span className="portal-eyebrow">Current</span><strong>{money.format(totals.buckets.current)}</strong></div>
      </section>

      <p className="portal-hint">
        Every unpaid bill, grouped by vendor and aged by due date. Click a vendor to see its open bills.
      </p>

      <div className="portal-table-wrap">
        <table className="portal-table">
          <thead>
            <tr>
              <th>Vendor</th>
              {AGING_BUCKETS.map((b) => <th className="r" key={b}>{AGING_BUCKET_LABEL[b]}</th>)}
              <th className="r">Total</th>
            </tr>
          </thead>
          <tbody>
            {vendors.length ? (
              vendors.map((v) => {
                const key = vendorKey(v);
                const isOpen = expanded === key;
                return (
                  <Fragment key={key}>
                    <tr>
                      <td>
                        <button className="portal-link" onClick={() => setExpanded(isOpen ? null : key)} type="button">
                          {v.vendorName}
                        </button>
                      </td>
                      {AGING_BUCKETS.map((b) => (
                        <td className="r" key={b}>{v[b] ? money.format(v[b]) : ""}</td>
                      ))}
                      <td className="r"><strong>{money.format(v.openTotal)}</strong></td>
                    </tr>
                    {isOpen ? (
                      <tr>
                        <td colSpan={AGING_BUCKETS.length + 2}>
                          <table className="portal-table">
                            <thead>
                              <tr>
                                <th>Reference #</th>
                                <th>Issued</th>
                                <th>Due</th>
                                <th className="r">Days past due</th>
                                <th className="r">Amount</th>
                              </tr>
                            </thead>
                            <tbody>
                              {v.bills.map((bill) => (
                                <tr key={bill.id}>
                                  <td>{bill.referenceNumber || `Bill #${bill.id}`}</td>
                                  <td>{fmtDate(bill.issuedDate)}</td>
                                  <td>{bill.dueDate ? fmtDate(bill.dueDate) : "—"}</td>
                                  <td className="r">{bill.daysPastDue > 0 ? count.format(bill.daysPastDue) : ""}</td>
                                  <td className="r">{money.format(bill.amount)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })
            ) : (
              <tr>
                <td className="portal-col-empty" colSpan={AGING_BUCKETS.length + 2}>Nothing owed to vendors right now.</td>
              </tr>
            )}
          </tbody>
          {vendors.length ? (
            <tfoot>
              <tr>
                <td><strong>Total</strong></td>
                {AGING_BUCKETS.map((b) => <td className="r" key={b}><strong>{money.format(totals.buckets[b])}</strong></td>)}
                <td className="r"><strong>{money.format(totals.grandTotal)}</strong></td>
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
    </div>
  );
}
