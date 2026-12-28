"use client";

import { useEffect, useState } from "react";
import type { Bill, Customer, Job, Vendor } from "@/lib/portal/types";
import { api } from "./api";
import { isImageFile } from "./image-lightbox";

const count = new Intl.NumberFormat("en-US");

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

  const reload = async () => {
    try {
      const res = await api<{ bills: Bill[] }>("GET", "/api/portal/bills");
      setBills(res.bills);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bills couldn't be loaded.");
    }
  };

  const jobFor = (id: number | null) => (id == null ? null : jobs.find((j) => j.id === id) || null);
  const selected = selectedId ? bills.find((b) => b.id === selectedId) || null : null;

  return (
    <div className="portal-crm">
      <div className="portal-title-row">
        <div>
          <span className="portal-eyebrow">Staff</span>
          <h1>Bills</h1>
        </div>
        <button className="portal-btn primary" onClick={() => setAdding(true)} type="button">New bill</button>
      </div>
      <p className="portal-hint">
        {count.format(bills.length)} {bills.length === 1 ? "bill" : "bills"}. For a vendor invoice that isn&apos;t tied to a
        Purchase Order -- attach the bill, then send it to Mercury Bill Pay for approval from there.
      </p>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}

      <div className="portal-table-wrap">
        <table className="portal-table">
          <thead>
            <tr>
              <th>Vendor</th>
              <th>Order</th>
              <th>Notes</th>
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
                    <td>{b.notes ? <span className="portal-muted small">{b.notes.slice(0, 60)}</span> : null}</td>
                    <td>{b.files.length}</td>
                    <td>{fmtDate(b.updatedAt)}</td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td className="portal-col-empty" colSpan={5}>No bills yet -- add one to get started.</td>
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
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const { busy, error, setError, submit } = useSubmit(async () => {
    await onSaved();
    close();
  });

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!vendorId && !vendorName.trim()) return setError("Give this bill a vendor.");
    const payload = {
      vendorId: vendorId ? Number(vendorId) : null,
      vendorName: vendorId ? vendors.find((v) => String(v.id) === vendorId)?.name || vendorName : vendorName,
      jobId: jobId ? Number(jobId) : null,
      notes,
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
      <label className="portal-field">Notes<textarea onChange={(e) => setNotes(e.target.value)} rows={3} value={notes} /></label>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}

      {bill ? <BillFilesSection bill={bill} onChanged={onSaved} /> : <p className="portal-hint">Save the bill first, then attach its documents.</p>}
    </ModalFrame>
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
        const response = await fetch(`/api/portal/bills/${bill.id}/files`, { method: "POST", body: formData });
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
