"use client";

import { useEffect, useState } from "react";
import type { Bill, BillPaidMethod, Customer, Job, Vendor } from "@/lib/portal/types";
import { api } from "./api";
import { isImageFile } from "./image-lightbox";
import { fitForm } from "@/lib/upload-form";

type MercuryLedger = { id: string; name: string };

const count = new Intl.NumberFormat("en-US");
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

const PAID_METHOD_LABEL: Record<BillPaidMethod, string> = {
  mercury_card: "Mercury card",
  other: "Other",
};

function fmtDate(value: string) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function fmtFileSize(bytes: number) {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Images open directly; anything else forces a download instead of letting the browser render it live (a stored content-type isn't fully trustworthy). */
function fileHref(f: { url: string; contentType: string }) {
  if (isImageFile(f.contentType)) return f.url;
  return `${f.url}${f.url.includes("?") ? "&" : "?"}download=1`;
}

function jobLabel(job: Job, customers: Customer[]) {
  const customer = customers.find((c) => c.id === job.customerId);
  const customerName = customer ? (customer.kind === "company" ? customer.companyName : [customer.firstName, customer.lastName].filter(Boolean).join(" ")) : "";
  const parts = [job.salesOrderNumber || `Job #${job.id}`, job.jobName || "Untitled job", customerName].filter(Boolean);
  return parts.join(" — ");
}

function useSubmit(onDone: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (run: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await run();
      await onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work. Try again.");
      setBusy(false);
    }
  };
  return { busy, error, setError, submit };
}

function ModalFrame({ title, children, footer, close }: { title: string; children: React.ReactNode; footer: React.ReactNode; close: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);
  return (
    <div className="portal-scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div aria-modal="true" className="portal-modal" role="dialog">
        <div className="portal-modal-head"><h2>{title}</h2></div>
        <div className="portal-modal-body">{children}</div>
        <div className="portal-modal-foot">{footer}</div>
      </div>
    </div>
  );
}

export function BillsApp({
  initialBills,
  vendors,
  jobs,
  customers,
  loadError,
}: {
  initialBills: Bill[];
  vendors: Vendor[];
  jobs: Job[];
  customers: Customer[];
  loadError: string;
}) {
  const [bills, setBills] = useState(initialBills);
  const [error, setError] = useState(loadError);
  const [adding, setAdding] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const [syncHadErrors, setSyncHadErrors] = useState(false);

  const reload = async () => {
    try {
      const res = await api<{ bills: Bill[] }>("GET", "/api/portal/bills");
      setBills(res.bills);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bills couldn't be loaded.");
    }
  };

  /** Posts or corrects Mercury Books bills in batches until none are left, then refreshes the list. */
  async function syncToMercury() {
    setSyncing(true);
    setSyncMessage("");
    setError("");
    let totalPosted = 0;
    const allErrors: { billId: number; vendorName: string; message: string }[] = [];
    try {
      for (let iterations = 0; iterations < 50; iterations++) {
        const res = await api<{ posted: number; remaining: number; errors: typeof allErrors }>("POST", "/api/portal/bills/sync-mercury");
        totalPosted += res.posted;
        allErrors.push(...res.errors);
        if (res.remaining <= 0) break;
      }
      setSyncHadErrors(allErrors.length > 0);
      setSyncMessage(
        allErrors.length
          ? `Synced ${totalPosted} ${totalPosted === 1 ? "bill" : "bills"} in Mercury Books. ${allErrors.length} failed: ${allErrors
              .map((e) => `${e.vendorName} (${e.message})`)
              .join("; ")}`
          : totalPosted
            ? `Synced ${totalPosted} ${totalPosted === 1 ? "bill" : "bills"} in Mercury Books.`
            : "Everything is already synced to Mercury Books.",
      );
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The Mercury sync couldn't be completed.");
    } finally {
      setSyncing(false);
    }
  }

  const jobFor = (id: number | null) => (id == null ? null : jobs.find((j) => j.id === id) || null);
  const selected = selectedId ? bills.find((b) => b.id === selectedId) || null : null;

  return (
    <div className="portal-crm">
      <div className="portal-title-row">
        <div>
          <span className="portal-eyebrow">Staff</span>
          <h1>Bills</h1>
        </div>
        <span className="portal-row-actions">
          <button className="portal-btn" disabled={syncing} onClick={() => void syncToMercury()} type="button">
            {syncing ? "Syncing…" : "Sync to Mercury"}
          </button>
          <button className="portal-btn primary" onClick={() => setAdding(true)} type="button">New bill</button>
        </span>
      </div>
      <p className="portal-hint">
        {count.format(bills.length)} {bills.length === 1 ? "bill" : "bills"}. For a vendor invoice that isn&apos;t tied to a
        Purchase Order -- attach the bill, then send it to Mercury Bill Pay for approval from there. Give it an amount and a
        category to also book it in Mercury Books the moment it&apos;s entered, for accrual accounting.
      </p>
      {syncMessage ? <p className={`portal-msg ${syncHadErrors ? "err" : "ok"}`} role="status">{syncMessage}</p> : null}
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}

      <div className="portal-table-wrap">
        <table className="portal-table">
          <thead>
            <tr>
              <th>Vendor</th>
              <th>Order</th>
              <th>Amount</th>
              <th>Category</th>
              <th>Due</th>
              <th>Status</th>
              <th>Files</th>
              <th>Updated</th>
            </tr>
          </thead>
          <tbody>
            {bills.length ? (
              bills.map((b) => {
                const job = jobFor(b.jobId);
                return (
                  <tr key={b.id}>
                    <td>
                      <button className="portal-link" onClick={() => setSelectedId(b.id)} type="button">
                        {b.vendorName || <span className="portal-muted">No vendor</span>}
                      </button>
                    </td>
                    <td>{job ? jobLabel(job, customers) : <span className="portal-muted">Not linked</span>}</td>
                    <td>{b.amount > 0 ? money.format(b.amount) : <span className="portal-muted">—</span>}</td>
                    <td>{b.ledgerName || <span className="portal-muted">—</span>}</td>
                    <td>{b.dueDate ? fmtDate(b.dueDate) : <span className="portal-muted">—</span>}</td>
                    <td>
                      {b.paid ? (
                        <span className="portal-pill ok">Paid</span>
                      ) : b.amount > 0 && b.ledgerId ? (
                        <span className={`portal-pill ${b.mercurySynced ? "ok" : "warn"}`}>{b.mercurySynced ? "In Mercury" : "Pending sync"}</span>
                      ) : (
                        <span className="portal-muted small">No amount yet</span>
                      )}
                    </td>
                    <td>{b.files.length}</td>
                    <td>{fmtDate(b.updatedAt)}</td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td className="portal-col-empty" colSpan={8}>No bills yet -- add one to get started.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {adding ? <BillModal close={() => setAdding(false)} jobs={jobs} onSaved={reload} bill={null} vendors={vendors} /> : null}
      {selected ? (
        <BillModal close={() => setSelectedId(null)} jobs={jobs} key={selected.id} onSaved={reload} bill={selected} vendors={vendors} />
      ) : null}
    </div>
  );
}

function BillModal({
  bill,
  vendors,
  jobs,
  close,
  onSaved,
}: {
  bill: Bill | null;
  vendors: Vendor[];
  jobs: Job[];
  close: () => void;
  onSaved: () => Promise<void>;
}) {
  const [vendorId, setVendorId] = useState(bill?.vendorId != null ? String(bill.vendorId) : "");
  const [vendorName, setVendorName] = useState(bill?.vendorName || "");
  const [jobId, setJobId] = useState(bill?.jobId != null ? String(bill.jobId) : "");
  const [notes, setNotes] = useState(bill?.notes || "");
  const [amount, setAmount] = useState(bill?.amount ? String(bill.amount) : "");
  const [ledgerId, setLedgerId] = useState(bill?.ledgerId || "");
  const [ledgerName, setLedgerName] = useState(bill?.ledgerName || "");
  const [referenceNumber, setReferenceNumber] = useState(bill?.referenceNumber || "");
  const [issuedDate, setIssuedDate] = useState(bill?.issuedDate || new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState(bill?.dueDate || "");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const { busy, error, setError, submit } = useSubmit(async () => {
    await onSaved();
    close();
  });

  const [ledgers, setLedgers] = useState<MercuryLedger[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    api<{ ledgers: MercuryLedger[] }>("GET", "/api/portal/bills/mercury-ledgers")
      .then((res) => !cancelled && setLedgers(res.ledgers))
      .catch(() => !cancelled && setLedgers([]));
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedVendor = vendorId ? vendors.find((v) => String(v.id) === vendorId) || null : null;

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!vendorId && !vendorName.trim()) return setError("Give this bill a vendor.");
    const payload = {
      vendorId: vendorId ? Number(vendorId) : null,
      vendorName: vendorId ? vendors.find((v) => String(v.id) === vendorId)?.name || vendorName : vendorName,
      jobId: jobId ? Number(jobId) : null,
      notes,
      amount: amount ? Number(amount) : 0,
      ledgerId,
      ledgerName,
      referenceNumber,
      issuedDate,
      dueDate,
    };
    void submit(() => (bill ? api("PATCH", `/api/portal/bills/${bill.id}`, payload) : api("POST", "/api/portal/bills", payload)));
  }

  return (
    <ModalFrame
      close={close}
      footer={
        <>
          {bill ? (
            confirmingDelete ? (
              <span className="portal-row-actions push-left">
                <span className="portal-muted small">Delete this bill?</span>
                <button
                  className="portal-btn small danger"
                  disabled={busy}
                  onClick={() => void submit(() => api("DELETE", `/api/portal/bills/${bill.id}`))}
                  type="button"
                >
                  Delete
                </button>
                <button className="portal-btn small" onClick={() => setConfirmingDelete(false)} type="button">Cancel</button>
              </span>
            ) : (
              <button className="portal-btn danger push-left" onClick={() => setConfirmingDelete(true)} type="button">Delete</button>
            )
          ) : null}
          <button className="portal-btn" onClick={close} type="button">Cancel</button>
          <button className="portal-btn primary" disabled={busy} onClick={save} type="button">{bill ? "Save" : "Create bill"}</button>
        </>
      }
      title={bill ? bill.vendorName || `Bill #${bill.id}` : "New bill"}
    >
      <div className="portal-row">
        <label className="portal-field">
          Vendor on file
          <select onChange={(e) => setVendorId(e.target.value)} value={vendorId}>
            <option value="">— Type a vendor name instead —</option>
            {vendors
              .slice()
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </label>
        {!vendorId ? (
          <label className="portal-field">
            Vendor name
            <input onChange={(e) => setVendorName(e.target.value)} value={vendorName} />
          </label>
        ) : null}
        <label className="portal-field">
          Order (optional)
          <select onChange={(e) => setJobId(e.target.value)} value={jobId}>
            <option value="">Not linked to an order</option>
            {jobs.map((j) => <option key={j.id} value={j.id}>{j.salesOrderNumber || `Job #${j.id}`} — {j.jobName || "Untitled"}</option>)}
          </select>
        </label>
      </div>
      {vendorId && !selectedVendor?.mercuryRecipientId ? (
        <p className="portal-hint">This vendor isn&apos;t linked to Mercury Books yet -- link it on the Vendors page before this bill can post there.</p>
      ) : null}
      <div className="portal-row">
        <label className="portal-field">
          Amount
          <input inputMode="decimal" onChange={(e) => setAmount(e.target.value)} placeholder="0.00" value={amount} />
        </label>
        <label className="portal-field">
          Category
          <select
            disabled={!ledgers}
            onChange={(e) => {
              setLedgerId(e.target.value);
              setLedgerName(ledgers?.find((l) => l.id === e.target.value)?.name || "");
            }}
            value={ledgerId}
          >
            <option value="">— Choose a category —</option>
            {(ledgers || []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        <label className="portal-field">
          Vendor&apos;s bill # (optional)
          <input onChange={(e) => setReferenceNumber(e.target.value)} value={referenceNumber} />
        </label>
      </div>
      <div className="portal-row">
        <label className="portal-field">Bill date<input onChange={(e) => setIssuedDate(e.target.value)} type="date" value={issuedDate} /></label>
        <label className="portal-field">Due date<input onChange={(e) => setDueDate(e.target.value)} type="date" value={dueDate} /></label>
      </div>
      <label className="portal-field">Notes<textarea onChange={(e) => setNotes(e.target.value)} rows={3} value={notes} /></label>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}

      {bill ? <BillPaidSection bill={bill} onChanged={onSaved} /> : null}
      {bill ? <BillFilesSection bill={bill} onChanged={onSaved} /> : <p className="portal-hint">Save the bill first, then attach its documents.</p>}
    </ModalFrame>
  );
}

/** Portal-side paid tracking -- not a Mercury Books write, since Mercury has no API to mark a bill paid without matching a real settled transaction. Just records what staff says happened. */
function BillPaidSection({ bill, onChanged }: { bill: Bill; onChanged: () => Promise<void> }) {
  const [method, setMethod] = useState<BillPaidMethod>(bill.paidMethod || "mercury_card");
  const [note, setNote] = useState(bill.paidNote || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function markPaid() {
    setBusy(true);
    setError("");
    try {
      await api("PATCH", `/api/portal/bills/${bill.id}/paid`, { method, note });
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't mark that paid.");
    } finally {
      setBusy(false);
    }
  }

  async function markUnpaid() {
    setBusy(true);
    setError("");
    try {
      await api("DELETE", `/api/portal/bills/${bill.id}/paid`);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't undo that.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="portal-files-section">
      <span className="portal-eyebrow">Payment</span>
      {bill.mercurySynced ? (
        <p className="portal-hint">
          Posted in Mercury Books under {bill.ledgerName || "its category"}.{" "}
          {bill.paidMethod === "mercury_card"
            ? "To close it out there too, match it to the card charge from inside Mercury Books."
            : "Mercury has no API to mark a bill paid without matching a real transaction, so paying it another way only updates this portal record."}
        </p>
      ) : null}
      {bill.paid ? (
        <>
          <p className="portal-hint">
            Paid via {PAID_METHOD_LABEL[bill.paidMethod || "other"]}{bill.paidAt ? ` on ${fmtDate(bill.paidAt)}` : ""}.
            {bill.paidNote ? ` ${bill.paidNote}` : ""}
          </p>
          <button className="portal-btn" disabled={busy} onClick={() => void markUnpaid()} type="button">Mark unpaid</button>
        </>
      ) : (
        <div className="portal-row">
          <label className="portal-field">
            Paid via
            <select onChange={(e) => setMethod(e.target.value as BillPaidMethod)} value={method}>
              <option value="mercury_card">Mercury card</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label className="portal-field">Note (optional)<input onChange={(e) => setNote(e.target.value)} value={note} /></label>
          <button className="portal-btn" disabled={busy} onClick={() => void markPaid()} type="button">Mark paid</button>
        </div>
      )}
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}
    </div>
  );
}

/** Drag-and-drop document uploads for a bill -- stored in Files under Bills / Bill #<n>, created the first time a file lands here. Each file can be sent to Mercury's Bill Pay inbox independently (and more than once, if needed). */
function BillFilesSection({ bill, onChanged }: { bill: Bill; onChanged: () => Promise<void> }) {
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [removingId, setRemovingId] = useState<number | null>(null);
  const [sendingId, setSendingId] = useState<number | null>(null);

  async function uploadFiles(fileList: FileList | File[]) {
    setUploading(true);
    setError("");
    try {
      for (const file of Array.from(fileList)) {
        const formData = new FormData();
        formData.append("file", file);
        const response = await fetch(`/api/portal/bills/${bill.id}/files`, { method: "POST", body: await fitForm(formData) });
        const data = (await response.json().catch(() => ({ ok: false }))) as { ok: boolean; error?: string };
        if (!data.ok) throw new Error(data.error || "That file couldn't be uploaded.");
      }
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That file couldn't be uploaded.");
    } finally {
      setUploading(false);
    }
  }

  async function removeFile(fileId: number) {
    setRemovingId(fileId);
    setError("");
    try {
      await api("DELETE", `/api/portal/bills/${bill.id}/files/${fileId}`);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't remove that file.");
    } finally {
      setRemovingId(null);
    }
  }

  async function sendToMercury(fileId: number) {
    setSendingId(fileId);
    setError("");
    try {
      await api("POST", `/api/portal/bills/${bill.id}/files/${fileId}/send-to-mercury`);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send that to Mercury. Try again.");
    } finally {
      setSendingId(null);
    }
  }

  return (
    <div className="portal-files-section">
      <span className="portal-eyebrow">Files</span>
      <label
        className={`portal-dropzone${dragOver ? " drag-over" : ""}`}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (e.dataTransfer.files?.length) void uploadFiles(e.dataTransfer.files);
        }}
      >
        <input
          multiple
          onChange={(e) => {
            if (e.target.files?.length) void uploadFiles(e.target.files);
            e.target.value = "";
          }}
          type="file"
        />
        <span>{uploading ? "Uploading…" : "Drag files here, or click to browse"}</span>
      </label>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}
      {bill.files.length ? (
        <ul className="portal-file-list">
          {bill.files.map((f) => {
            const lastSend = f.mercurySends[0];
            return (
              <li key={f.id}>
                <a href={fileHref(f)} rel="noreferrer" target="_blank">{f.fileName}</a>
                <span className="portal-muted small">{fmtFileSize(f.size)}</span>
                {lastSend ? (
                  <span className="portal-pill ok">Sent to Mercury {fmtDate(lastSend.sentAt)}</span>
                ) : null}
                <button disabled={sendingId === f.id} onClick={() => void sendToMercury(f.id)} type="button">
                  {sendingId === f.id ? "Sending…" : lastSend ? "Resend to Mercury" : "Send to Mercury"}
                </button>
                <button
                  aria-label={`Remove ${f.fileName}`}
                  disabled={removingId === f.id}
                  onClick={() => void removeFile(f.id)}
                  type="button"
                >
                  Remove
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="portal-muted small">No files yet.</p>
      )}
    </div>
  );
}
