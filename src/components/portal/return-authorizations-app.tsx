"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CARRIERS, carrierTrackingUrl, detectCarrier } from "@/lib/portal/shipping";
import type { ReimbursementMethod, ReturnAuthorization, ReturnAuthorizationStatus, Vendor } from "@/lib/portal/types";
import { api } from "./api";

const count = new Intl.NumberFormat("en-US");

const STATUS_LABEL: Record<ReturnAuthorizationStatus, string> = {
  open: "Open",
  shipped: "Shipped",
  completed: "Completed",
  cancelled: "Cancelled",
};
const STATUSES = Object.keys(STATUS_LABEL) as ReturnAuthorizationStatus[];

const METHOD_LABEL: Record<ReimbursementMethod, string> = {
  credit: "Credit",
  refund: "Refund",
  replacement: "Replacement",
  other: "Other",
};
const METHODS = Object.keys(METHOD_LABEL) as ReimbursementMethod[];

function fmtDate(value: string) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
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

export function ReturnAuthorizationsApp({
  initialReturnAuthorizations,
  vendors,
  loadError,
}: {
  initialReturnAuthorizations: ReturnAuthorization[];
  vendors: Vendor[];
  loadError: string;
}) {
  const [returnAuthorizations, setReturnAuthorizations] = useState(initialReturnAuthorizations);
  const [error, setError] = useState(loadError);
  const [adding, setAdding] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [view, setView] = useState<"table" | "board">("table");
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<ReturnAuthorizationStatus | null>(null);

  const reload = async () => {
    try {
      const res = await api<{ returnAuthorizations: ReturnAuthorization[] }>("GET", "/api/portal/return-authorizations");
      setReturnAuthorizations(res.returnAuthorizations);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Return authorizations couldn't be loaded.");
    }
  };

  const vendorName = (id: number | null) => vendors.find((v) => v.id === id)?.name || "";
  const selected = selectedId ? returnAuthorizations.find((r) => r.id === selectedId) || null : null;

  const byStatus = useMemo(() => {
    const m = new Map<ReturnAuthorizationStatus, ReturnAuthorization[]>(STATUSES.map((s) => [s, [] as ReturnAuthorization[]]));
    for (const ra of returnAuthorizations) m.get(ra.status)?.push(ra);
    return m;
  }, [returnAuthorizations]);

  /** Drags an RA card to a new status column -- resends the whole RA (the PATCH route always replaces it), updating right away and reverting if the save fails. */
  async function moveReturnAuthorization(id: number, status: ReturnAuthorizationStatus) {
    const previous = returnAuthorizations;
    const ra = previous.find((r) => r.id === id);
    if (!ra || ra.status === status) return;
    setReturnAuthorizations((current) => current.map((r) => (r.id === id ? { ...r, status } : r)));
    try {
      await api("PATCH", `/api/portal/return-authorizations/${id}`, {
        vendorId: ra.vendorId,
        raNumber: ra.raNumber,
        status,
        reimbursementMethod: ra.reimbursementMethod,
        notes: ra.notes,
        trackingNumber: ra.trackingNumber,
        carrier: ra.carrier,
      });
    } catch (err) {
      setReturnAuthorizations(previous);
      setError(err instanceof Error ? err.message : "Couldn't move that return authorization. Try again.");
    }
  }

  return (
    <div className="portal-crm">
      <div className="portal-title-row">
        <div>
          <span className="portal-eyebrow">Staff</span>
          <h1>Return Authorizations</h1>
        </div>
        <span className="portal-row-actions">
          <button className="portal-btn primary" onClick={() => setAdding(true)} type="button">New return authorization</button>
        </span>
      </div>
      <p className="portal-hint">{count.format(returnAuthorizations.length)} {returnAuthorizations.length === 1 ? "return authorization" : "return authorizations"}.</p>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}

      <nav aria-label="View" className="portal-tabs" role="tablist">
        <button aria-selected={view === "table"} onClick={() => setView("table")} role="tab" type="button">Table</button>
        <button aria-selected={view === "board"} onClick={() => setView("board")} role="tab" type="button">Board</button>
      </nav>

      {view === "table" ? (
        <div className="portal-table-wrap">
          <table className="portal-table">
            <thead>
              <tr>
                <th>RA #</th>
                <th>Vendor</th>
                <th>Memo</th>
                <th>Method</th>
                <th>Status</th>
                <th>Tracking #</th>
                <th>Updated</th>
              </tr>
            </thead>
            <tbody>
              {returnAuthorizations.length ? (
                returnAuthorizations.map((ra) => (
                  <tr key={ra.id}>
                    <td>
                      {ra.notes ? (
                        <span className="portal-hover-note">
                          <button className="portal-link" onClick={() => setSelectedId(ra.id)} type="button">
                            {ra.raNumber || `RA #${ra.id}`}
                          </button>
                          <span className="portal-hover-note__box">{ra.notes}</span>
                        </span>
                      ) : (
                        <button className="portal-link" onClick={() => setSelectedId(ra.id)} type="button">
                          {ra.raNumber || `RA #${ra.id}`}
                        </button>
                      )}
                    </td>
                    <td>{vendorName(ra.vendorId) || <span className="portal-muted">No vendor</span>}</td>
                    <td title={ra.notes}>
                      {ra.notes ? (ra.notes.length > 15 ? `${ra.notes.slice(0, 15)}…` : ra.notes) : <span className="portal-muted">—</span>}
                    </td>
                    <td>{METHOD_LABEL[ra.reimbursementMethod]}</td>
                    <td><span className={`portal-badge${ra.status === "completed" ? " ok" : ""}`}>{STATUS_LABEL[ra.status]}</span></td>
                    <td>
                      {ra.trackingNumber ? (
                        (() => {
                          const url = carrierTrackingUrl(ra.carrier, ra.trackingNumber);
                          return url ? (
                            <a href={url} rel="noreferrer" target="_blank">{ra.trackingNumber}</a>
                          ) : (
                            ra.trackingNumber
                          );
                        })()
                      ) : (
                        <span className="portal-muted">—</span>
                      )}
                    </td>
                    <td>{fmtDate(ra.updatedAt)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td className="portal-col-empty" colSpan={7}>No return authorizations yet -- add one to get started.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="portal-board">
          {STATUSES.map((s) => {
            const items = byStatus.get(s) || [];
            return (
              <div className={`portal-col ${s}`} key={s}>
                <div className="portal-col-head">
                  <h3>{STATUS_LABEL[s]}</h3>
                  <span className="portal-count">{items.length}</span>
                </div>
                <div
                  className={`portal-cards${dragOverStatus === s ? " drag-over" : ""}`}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setDragOverStatus((current) => (current === s ? null : current));
                    }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (dragOverStatus !== s) setDragOverStatus(s);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOverStatus(null);
                    const id = Number(e.dataTransfer.getData("text/plain"));
                    if (id) void moveReturnAuthorization(id, s);
                  }}
                >
                  {items.length ? (
                    items.map((ra) => (
                      <button
                        className={`portal-card${draggingId === ra.id ? " dragging" : ""}`}
                        draggable
                        key={ra.id}
                        onClick={() => setSelectedId(ra.id)}
                        onDragEnd={() => setDraggingId(null)}
                        onDragStart={(e) => {
                          setDraggingId(ra.id);
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData("text/plain", String(ra.id));
                        }}
                        type="button"
                      >
                        <div className="portal-card-head">
                          <h4>{ra.raNumber || `RA #${ra.id}`}</h4>
                          <span className="portal-card-total">{METHOD_LABEL[ra.reimbursementMethod]}</span>
                        </div>
                        <p className="portal-card-jobname">{vendorName(ra.vendorId) || "No vendor"}</p>
                        <div className="portal-card-foot">
                          <span className="portal-muted small">Updated {fmtDate(ra.updatedAt)}</span>
                        </div>
                      </button>
                    ))
                  ) : (
                    <p className="portal-col-empty">No return authorizations.</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {adding ? (
        <ReturnAuthorizationModal close={() => setAdding(false)} onSaved={reload} returnAuthorization={null} vendors={vendors} />
      ) : null}
      {selected ? (
        <ReturnAuthorizationModal
          close={() => setSelectedId(null)}
          key={selected.id}
          onSaved={reload}
          returnAuthorization={selected}
          vendors={vendors}
        />
      ) : null}
    </div>
  );
}

function VendorCombobox({ vendors, value, onChange }: { vendors: Vendor[]; value: string; onChange: (id: string) => void }) {
  const options = useMemo(
    () => vendors.map((v) => ({ id: v.id, name: v.name })).sort((a, b) => a.name.localeCompare(b.name)),
    [vendors],
  );
  const selectedName = options.find((o) => String(o.id) === value)?.name || "";
  const [query, setQuery] = useState(selectedName);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQuery(selectedName);
  }, [value, selectedName]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery(selectedName);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open, selectedName]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || q === selectedName.toLowerCase()) return options;
    return options.filter((o) => o.name.toLowerCase().includes(q));
  }, [options, query, selectedName]);

  function pick(id: number) {
    onChange(String(id));
    setOpen(false);
  }

  return (
    <div className="portal-combobox" ref={boxRef}>
      <input
        aria-label="Vendor name"
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        placeholder="Search vendors…"
        value={query}
      />
      {open ? (
        <div className="portal-combobox__menu" role="listbox">
          {filtered.length ? (
            filtered.map((o) => (
              <button
                className="portal-combobox__option"
                key={o.id}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(o.id);
                }}
                type="button"
              >
                {o.name}
              </button>
            ))
          ) : (
            <p className="portal-combobox__empty">No vendors match &quot;{query}&quot;.</p>
          )}
        </div>
      ) : null}
    </div>
  );
}

function ReturnAuthorizationModal({
  returnAuthorization,
  vendors,
  close,
  onSaved,
}: {
  returnAuthorization: ReturnAuthorization | null;
  vendors: Vendor[];
  close: () => void;
  onSaved: () => Promise<void>;
}) {
  const [vendorId, setVendorId] = useState(returnAuthorization?.vendorId != null ? String(returnAuthorization.vendorId) : "");
  const [raNumber, setRaNumber] = useState(returnAuthorization?.raNumber || "");
  const [status, setStatus] = useState<ReturnAuthorizationStatus>(returnAuthorization?.status || "open");
  const [reimbursementMethod, setReimbursementMethod] = useState<ReimbursementMethod>(returnAuthorization?.reimbursementMethod || "other");
  const [notes, setNotes] = useState(returnAuthorization?.notes || "");
  const [trackingNumber, setTrackingNumber] = useState(returnAuthorization?.trackingNumber || "");
  const [carrier, setCarrier] = useState(returnAuthorization?.carrier || "");
  const [carrierTouched, setCarrierTouched] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  function onTrackingChange(value: string) {
    setTrackingNumber(value);
    if (!carrierTouched) setCarrier(detectCarrier(value));
  }
  const { busy, error, setError, submit } = useSubmit(async () => {
    await onSaved();
    close();
  });

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!vendorId) return setError("Choose a vendor for this return authorization.");
    const payload = { vendorId: Number(vendorId), raNumber, status, reimbursementMethod, notes, trackingNumber, carrier };
    void submit(() =>
      returnAuthorization
        ? api("PATCH", `/api/portal/return-authorizations/${returnAuthorization.id}`, payload)
        : api("POST", "/api/portal/return-authorizations", payload),
    );
  }

  return (
    <ModalFrame
      close={close}
      footer={
        <>
          {returnAuthorization ? (
            confirmingDelete ? (
              <span className="portal-row-actions push-left">
                <span className="portal-muted small">Delete this return authorization?</span>
                <button
                  className="portal-btn small danger"
                  disabled={busy}
                  onClick={() => void submit(() => api("DELETE", `/api/portal/return-authorizations/${returnAuthorization.id}`))}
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
          <button className="portal-btn primary" disabled={busy} onClick={save} type="button">
            {returnAuthorization ? "Save" : "Create return authorization"}
          </button>
        </>
      }
      title={returnAuthorization ? returnAuthorization.raNumber || `RA #${returnAuthorization.id}` : "New return authorization"}
    >
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}
      <div className="portal-row">
        <label className="portal-field">
          Vendor
          <VendorCombobox onChange={setVendorId} value={vendorId} vendors={vendors} />
        </label>
        <label className="portal-field">
          RA #<input onChange={(e) => setRaNumber(e.target.value)} placeholder="The vendor's RA number" value={raNumber} />
        </label>
      </div>
      <div className="portal-row">
        <label className="portal-field">
          Method of reimbursement
          <select onChange={(e) => setReimbursementMethod(e.target.value as ReimbursementMethod)} value={reimbursementMethod}>
            {METHODS.map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
          </select>
        </label>
        <label className="portal-field">
          Status
          <select onChange={(e) => setStatus(e.target.value as ReturnAuthorizationStatus)} value={status}>
            {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
        </label>
      </div>
      <div className="portal-row">
        <label className="portal-field">
          Tracking #
          <input onChange={(e) => onTrackingChange(e.target.value)} placeholder="Tracking number" value={trackingNumber} />
        </label>
        <label className="portal-field">
          Carrier
          <select
            onChange={(e) => {
              setCarrier(e.target.value);
              setCarrierTouched(true);
            }}
            value={carrier}
          >
            <option value="">Carrier…</option>
            {CARRIERS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      </div>
      <label className="portal-field">Notes<textarea onChange={(e) => setNotes(e.target.value)} rows={3} value={notes} /></label>
    </ModalFrame>
  );
}
