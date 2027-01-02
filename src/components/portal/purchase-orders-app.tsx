"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Address, CatalogItem, Customer, Job, PurchaseOrder, PurchaseOrderStatus, ShipToAddressPreset, Vendor } from "@/lib/portal/types";
import { api } from "./api";
import { ItemNameField } from "./crm-app";
import { isImageFile } from "./image-lightbox";
import { formatPhone } from "./phone";
import { fitForm } from "@/lib/upload-form";

const count = new Intl.NumberFormat("en-US");
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export const STATUS_LABEL: Record<PurchaseOrderStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  received: "Received",
  cancelled: "Cancelled",
};
const STATUSES = Object.keys(STATUS_LABEL) as PurchaseOrderStatus[];

export function fmtDate(value: string) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function poTotal(po: Pick<PurchaseOrder, "lines">) {
  return po.lines.reduce((sum, l) => sum + l.quantity * l.unitCost, 0);
}

/** The number staff and vendors see -- the stored po_number is a plain sequential integer; "GM" is a display-only prefix. */
export function poLabel(poNumber: number) {
  return `GM${poNumber}`;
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

function ModalFrame({ title, children, footer, close, wide }: { title: string; children: React.ReactNode; footer: React.ReactNode; close: () => void; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);
  return (
    <div className="portal-scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div aria-modal="true" className={`portal-modal${wide ? " portal-modal-wide" : ""}`} role="dialog">
        <div className="portal-modal-head"><h2>{title}</h2></div>
        <div className="portal-modal-body">{children}</div>
        <div className="portal-modal-foot">{footer}</div>
      </div>
    </div>
  );
}

function jobLabel(job: Job, customers: Customer[]) {
  const customer = customers.find((c) => c.id === job.customerId);
  const customerName = customer ? (customer.kind === "company" ? customer.companyName : [customer.firstName, customer.lastName].filter(Boolean).join(" ")) : "";
  const parts = [job.salesOrderNumber || `Job #${job.id}`, job.jobName || "Untitled job", customerName].filter(Boolean);
  return parts.join(" — ");
}

export function PurchaseOrdersApp({
  initialPurchaseOrders,
  initialVendors,
  jobs,
  customers,
  defaultShipToAddress,
  initialShipToAddressPresets,
  loadError,
}: {
  initialPurchaseOrders: PurchaseOrder[];
  initialVendors: Vendor[];
  jobs: Job[];
  customers: Customer[];
  /** The business's own address, from Business Info settings -- prefills a new PO's Ship to. */
  defaultShipToAddress: Address;
  initialShipToAddressPresets: ShipToAddressPreset[];
  loadError: string;
}) {
  const [purchaseOrders, setPurchaseOrders] = useState(initialPurchaseOrders);
  const [vendors, setVendors] = useState(initialVendors);
  const [shipToAddressPresets, setShipToAddressPresets] = useState(initialShipToAddressPresets);
  const [error, setError] = useState(loadError);
  const [adding, setAdding] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [managingVendors, setManagingVendors] = useState(false);
  const [view, setView] = useState<"table" | "board">("table");
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<PurchaseOrderStatus | null>(null);

  const reload = async () => {
    try {
      const res = await api<{ purchaseOrders: PurchaseOrder[] }>("GET", "/api/portal/purchase-orders");
      setPurchaseOrders(res.purchaseOrders);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Purchase orders couldn't be loaded.");
    }
  };

  const reloadVendors = async () => {
    const res = await api<{ vendors: Vendor[] }>("GET", "/api/portal/vendors");
    setVendors(res.vendors);
  };

  const reloadShipToAddressPresets = async () => {
    const res = await api<{ presets: ShipToAddressPreset[] }>("GET", "/api/portal/purchase-orders/ship-to-addresses");
    setShipToAddressPresets(res.presets);
  };

  const vendorName = (id: number | null) => vendors.find((v) => v.id === id)?.name || "";
  const jobsFor = (ids: number[]) => ids.map((id) => jobs.find((j) => j.id === id)).filter((j): j is Job => Boolean(j));
  const selected = selectedId ? purchaseOrders.find((p) => p.id === selectedId) || null : null;

  const byStatus = useMemo(() => {
    const m = new Map<PurchaseOrderStatus, PurchaseOrder[]>(STATUSES.map((s) => [s, [] as PurchaseOrder[]]));
    for (const po of purchaseOrders) m.get(po.status)?.push(po);
    return m;
  }, [purchaseOrders]);

  /** Drags a PO card to a new status column -- resends the whole PO (the PATCH route always replaces it), updating right away and reverting if the save fails. */
  async function movePurchaseOrder(id: number, status: PurchaseOrderStatus) {
    const previous = purchaseOrders;
    const po = previous.find((p) => p.id === id);
    if (!po || po.status === status) return;
    setPurchaseOrders((current) => current.map((p) => (p.id === id ? { ...p, status } : p)));
    try {
      await api("PATCH", `/api/portal/purchase-orders/${id}`, {
        vendorId: po.vendorId,
        jobIds: po.jobIds,
        status,
        billed: po.billed,
        notes: po.notes,
        shipToAddress: po.shipToAddress,
        lines: po.lines,
      });
    } catch (err) {
      setPurchaseOrders(previous);
      setError(err instanceof Error ? err.message : "Couldn't move that purchase order. Try again.");
    }
  }

  return (
    <div className="portal-crm">
      <div className="portal-title-row">
        <div>
          <span className="portal-eyebrow">Staff</span>
          <h1>Purchase Orders</h1>
        </div>
        <span className="portal-row-actions">
          <button className="portal-btn" onClick={() => setManagingVendors(true)} type="button">Manage vendors</button>
          <button className="portal-btn primary" onClick={() => setAdding(true)} type="button">New purchase order</button>
        </span>
      </div>
      <p className="portal-hint">{count.format(purchaseOrders.length)} {purchaseOrders.length === 1 ? "purchase order" : "purchase orders"}.</p>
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
                <th>PO #</th>
                <th>Vendor</th>
                <th>Memo</th>
                <th>Sales order</th>
                <th>Status</th>
                <th>Billed</th>
                <th className="r">Total</th>
                <th>Updated</th>
              </tr>
            </thead>
            <tbody>
              {purchaseOrders.length ? (
                purchaseOrders.map((po) => {
                  const linkedJobs = jobsFor(po.jobIds);
                  return (
                    <tr key={po.id}>
                      <td>
                        {po.notes ? (
                          <span className="portal-hover-note">
                            <button className="portal-link" onClick={() => setSelectedId(po.id)} type="button">PO #{poLabel(po.poNumber)}</button>
                            <span className="portal-hover-note__box">{po.notes}</span>
                          </span>
                        ) : (
                          <button className="portal-link" onClick={() => setSelectedId(po.id)} type="button">PO #{poLabel(po.poNumber)}</button>
                        )}
                      </td>
                      <td>{vendorName(po.vendorId) || <span className="portal-muted">No vendor</span>}</td>
                      <td title={po.notes}>
                        {po.notes ? (po.notes.length > 15 ? `${po.notes.slice(0, 15)}…` : po.notes) : <span className="portal-muted">—</span>}
                      </td>
                      <td>
                        {linkedJobs.length ? (
                          linkedJobs.map((j) => j.salesOrderNumber || `Job #${j.id}`).join(", ")
                        ) : (
                          <span className="portal-muted">Not linked</span>
                        )}
                      </td>
                      <td><span className={`portal-badge${po.status === "received" ? " ok" : ""}`}>{STATUS_LABEL[po.status]}</span></td>
                      <td><span className={`portal-pill ${po.billed ? "ok" : "out"}`}>{po.billed ? "Billed" : "Not billed"}</span></td>
                      <td className="r">{money.format(poTotal(po))}</td>
                      <td>{fmtDate(po.updatedAt)}</td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td className="portal-col-empty" colSpan={8}>No purchase orders yet -- add one to get started.</td>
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
                    if (id) void movePurchaseOrder(id, s);
                  }}
                >
                  {items.length ? (
                    items.map((po) => {
                      const linkedJobs = jobsFor(po.jobIds);
                      return (
                        <button
                          className={`portal-card${draggingId === po.id ? " dragging" : ""}`}
                          draggable
                          key={po.id}
                          onClick={() => setSelectedId(po.id)}
                          onDragEnd={() => setDraggingId(null)}
                          onDragStart={(e) => {
                            setDraggingId(po.id);
                            e.dataTransfer.effectAllowed = "move";
                            e.dataTransfer.setData("text/plain", String(po.id));
                          }}
                          type="button"
                        >
                          <div className="portal-card-head">
                            <h4>PO #{poLabel(po.poNumber)}</h4>
                            <span className="portal-card-total">{money.format(poTotal(po))}</span>
                          </div>
                          <p className="portal-card-jobname">{vendorName(po.vendorId) || "No vendor"}</p>
                          <div className="portal-card-meta">
                            <span className="portal-muted">
                              {linkedJobs.length ? linkedJobs.map((j) => j.salesOrderNumber || `Job #${j.id}`).join(", ") : "Not linked"}
                            </span>
                            <span className={`portal-pill ${po.billed ? "ok" : "out"}`}>{po.billed ? "Billed" : "Not billed"}</span>
                          </div>
                          <div className="portal-card-foot">
                            <span className="portal-muted small">Updated {fmtDate(po.updatedAt)}</span>
                          </div>
                        </button>
                      );
                    })
                  ) : (
                    <p className="portal-col-empty">No purchase orders.</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {adding ? (
        <PurchaseOrderModal
          close={() => setAdding(false)}
          customers={customers}
          defaultShipToAddress={defaultShipToAddress}
          jobs={jobs}
          onPresetsChanged={reloadShipToAddressPresets}
          onSaved={reload}
          purchaseOrder={null}
          shipToAddressPresets={shipToAddressPresets}
          vendors={vendors}
        />
      ) : null}
      {selected ? (
        <PurchaseOrderModal
          close={() => setSelectedId(null)}
          customers={customers}
          defaultShipToAddress={defaultShipToAddress}
          jobs={jobs}
          key={selected.id}
          onPresetsChanged={reloadShipToAddressPresets}
          onSaved={reload}
          purchaseOrder={selected}
          shipToAddressPresets={shipToAddressPresets}
          vendors={vendors}
        />
      ) : null}
      {managingVendors ? <VendorsModal close={() => setManagingVendors(false)} onChanged={reloadVendors} vendors={vendors} /> : null}
    </div>
  );
}

/** "item" is the usual itemized line (name/description/color/size/qty/cost); "expense" is a lazy
 * shortcut for a flat cost like "COGS" -- it reuses the exact same underlying fields (itemName
 * holds the category, unitCost holds the amount, quantity is pinned to 1), so saving and totals
 * work identically either way and nothing new needs to be stored. */
type LineForm = { mode: "item" | "expense"; itemName: string; description: string; color: string; size: string; quantity: string; unitCost: string };

function emptyLine(mode: LineForm["mode"] = "item"): LineForm {
  return { mode, itemName: "", description: "", color: "", size: "", quantity: "1", unitCost: "0" };
}

function setLineMode(line: LineForm, mode: LineForm["mode"]): LineForm {
  if (mode === "expense") return { ...line, mode, description: "", color: "", size: "", quantity: "1" };
  return { ...line, mode };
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

  // Keeps the box's text in sync when the selection changes from outside (e.g. switching purchase orders).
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

function PurchaseOrderModal({
  purchaseOrder,
  vendors,
  jobs,
  customers,
  defaultShipToAddress,
  shipToAddressPresets,
  onPresetsChanged,
  close,
  onSaved,
}: {
  purchaseOrder: PurchaseOrder | null;
  vendors: Vendor[];
  jobs: Job[];
  customers: Customer[];
  defaultShipToAddress: Address;
  shipToAddressPresets: ShipToAddressPreset[];
  onPresetsChanged: () => Promise<void>;
  close: () => void;
  onSaved: () => Promise<void>;
}) {
  const [vendorId, setVendorId] = useState(purchaseOrder?.vendorId != null ? String(purchaseOrder.vendorId) : "");
  const [jobIds, setJobIds] = useState<number[]>(purchaseOrder?.jobIds || []);
  const [status, setStatus] = useState<PurchaseOrderStatus>(purchaseOrder?.status || "draft");
  const [billed, setBilled] = useState(purchaseOrder?.billed || false);
  const [notes, setNotes] = useState(purchaseOrder?.notes || "");
  const [shipTo, setShipTo] = useState<Address>(purchaseOrder?.shipToAddress || defaultShipToAddress);
  const lastShipZipLookup = useRef("");
  const [shipZipStatus, setShipZipStatus] = useState<"idle" | "looking" | "miss">("idle");
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetLabel, setPresetLabel] = useState("");
  const [presetError, setPresetError] = useState("");
  const [presetBusy, setPresetBusy] = useState(false);
  const [managingPresets, setManagingPresets] = useState(false);

  async function savePreset() {
    if (!presetLabel.trim()) return setPresetError("Give this address a label, like \"Main Warehouse\".");
    setPresetBusy(true);
    setPresetError("");
    try {
      await api("POST", "/api/portal/purchase-orders/ship-to-addresses", { label: presetLabel, ...shipTo });
      await onPresetsChanged();
      setSavingPreset(false);
      setPresetLabel("");
    } catch (err) {
      setPresetError(err instanceof Error ? err.message : "Couldn't save that address. Try again.");
    } finally {
      setPresetBusy(false);
    }
  }

  async function lookupShipZip() {
    const zip = shipTo.zip.trim();
    if (!/^\d{5}$/.test(zip) || zip === lastShipZipLookup.current) return;
    lastShipZipLookup.current = zip;
    setShipZipStatus("looking");
    try {
      const res = await api<{ city: string; state: string }>("GET", `/api/portal/zip-lookup?zip=${zip}`);
      setShipTo((a) => ({ ...a, zip, city: res.city || a.city, state: res.state || a.state }));
      setShipZipStatus("idle");
    } catch {
      setShipZipStatus("miss");
    }
  }
  const [lines, setLines] = useState<LineForm[]>(
    purchaseOrder?.lines.length
      ? purchaseOrder.lines.map((l) => ({
          mode: "item" as const,
          itemName: l.itemName,
          description: l.description,
          color: l.color,
          size: l.size,
          quantity: String(l.quantity),
          unitCost: String(l.unitCost),
        }))
      : [emptyLine()],
  );
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const { busy, error, setError, submit } = useSubmit(async () => {
    await onSaved();
    close();
  });

  const total = lines.reduce((sum, l) => sum + (Number(l.quantity) || 0) * (Number(l.unitCost) || 0), 0);

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!vendorId) return setError("Choose a vendor for this purchase order.");
    const payload = {
      vendorId: Number(vendorId),
      jobIds,
      status,
      billed,
      notes,
      shipToAddress: shipTo,
      lines: lines
        .filter((l) => l.itemName.trim() || l.description.trim())
        .map((l) => ({
          itemName: l.itemName,
          description: l.description,
          color: l.color,
          size: l.size,
          quantity: Number(l.quantity) || 0,
          unitCost: Number(l.unitCost) || 0,
        })),
    };
    void submit(() =>
      purchaseOrder
        ? api("PATCH", `/api/portal/purchase-orders/${purchaseOrder.id}`, payload)
        : api("POST", "/api/portal/purchase-orders", payload),
    );
  }

  return (
    <>
    <ModalFrame
      close={close}
      footer={
        <>
          {purchaseOrder ? (
            confirmingDelete ? (
              <span className="portal-row-actions push-left">
                <span className="portal-muted small">Delete this purchase order?</span>
                <button
                  className="portal-btn small danger"
                  disabled={busy}
                  onClick={() => void submit(() => api("DELETE", `/api/portal/purchase-orders/${purchaseOrder.id}`))}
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
          <button className="portal-btn primary" disabled={busy} onClick={save} type="button">{purchaseOrder ? "Save" : "Create purchase order"}</button>
        </>
      }
      title={purchaseOrder ? `PO #${poLabel(purchaseOrder.poNumber)}` : "New purchase order"}
      wide
    >
      <div className="portal-row">
        <label className="portal-field">
          Vendor
          <VendorCombobox onChange={setVendorId} value={vendorId} vendors={vendors} />
        </label>
        <label className="portal-field">
          Status
          <select onChange={(e) => setStatus(e.target.value as PurchaseOrderStatus)} value={status}>
            {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
        </label>
        <label className="portal-field">
          Billed by vendor?
          <select onChange={(e) => setBilled(e.target.value === "yes")} value={billed ? "yes" : "no"}>
            <option value="no">Not billed</option>
            <option value="yes">Billed</option>
          </select>
        </label>
      </div>

      <span className="portal-eyebrow">Ship to</span>
      {shipToAddressPresets.length ? (
        <label className="portal-field">
          Use a standard address
          <select
            onChange={(e) => {
              const preset = shipToAddressPresets.find((p) => p.id === Number(e.target.value));
              if (preset) setShipTo({ name: preset.name, line1: preset.line1, line2: preset.line2, city: preset.city, state: preset.state, zip: preset.zip, country: preset.country });
              e.target.value = "";
            }}
            value=""
          >
            <option value="">Choose a saved address…</option>
            {shipToAddressPresets.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
      ) : null}
      <div className="portal-row-actions">
        {savingPreset ? (
          <>
            <input autoFocus onChange={(e) => setPresetLabel(e.target.value)} placeholder="Label, like Main Warehouse" value={presetLabel} />
            <button className="portal-btn small" disabled={presetBusy} onClick={() => void savePreset()} type="button">Save</button>
            <button className="portal-btn small" onClick={() => { setSavingPreset(false); setPresetError(""); }} type="button">Cancel</button>
          </>
        ) : (
          <button className="portal-link" onClick={() => setSavingPreset(true)} type="button">+ Save Address</button>
        )}
        <button className="portal-btn small" onClick={() => setManagingPresets(true)} type="button">Manage standard addresses</button>
      </div>
      {presetError ? <p className="portal-msg err" role="alert">{presetError}</p> : null}
      <label className="portal-field">Name<input onChange={(e) => setShipTo({ ...shipTo, name: e.target.value })} value={shipTo.name} /></label>
      <label className="portal-field">Address line 1<input onChange={(e) => setShipTo({ ...shipTo, line1: e.target.value })} value={shipTo.line1} /></label>
      <label className="portal-field">Address line 2<input onChange={(e) => setShipTo({ ...shipTo, line2: e.target.value })} value={shipTo.line2} /></label>
      <div className="portal-row">
        <label className="portal-field">
          Zip<input inputMode="numeric" onBlur={lookupShipZip} onChange={(e) => setShipTo({ ...shipTo, zip: e.target.value })} value={shipTo.zip} />
        </label>
        <label className="portal-field">City<input onChange={(e) => setShipTo({ ...shipTo, city: e.target.value })} value={shipTo.city} /></label>
        <label className="portal-field">State<input onChange={(e) => setShipTo({ ...shipTo, state: e.target.value })} value={shipTo.state} /></label>
      </div>
      {shipZipStatus === "miss" ? <p className="portal-hint">Couldn&apos;t look up that ZIP code -- enter the city and state yourself.</p> : null}

      <label className="portal-field">
        Sales orders (optional — select every job this PO is ordering goods for)
        <select
          onChange={(e) => {
            const id = Number(e.target.value);
            if (id) setJobIds((current) => (current.includes(id) ? current : [...current, id]));
            e.target.value = "";
          }}
          value=""
        >
          <option value="">Add a sales order…</option>
          {jobs.filter((j) => !jobIds.includes(j.id)).map((j) => <option key={j.id} value={j.id}>{jobLabel(j, customers)}</option>)}
        </select>
      </label>
      {jobIds.length ? (
        <p className="portal-chips">
          {jobIds.map((id) => {
            const job = jobs.find((j) => j.id === id);
            return (
              <span className="portal-pill ok" key={id}>
                {job ? jobLabel(job, customers) : `Job #${id}`}{" "}
                <button
                  aria-label="Remove this sales order"
                  className="portal-pill-remove"
                  onClick={() => setJobIds(jobIds.filter((x) => x !== id))}
                  type="button"
                >
                  ×
                </button>
              </span>
            );
          })}
        </p>
      ) : null}

      <div className="portal-lines">
        {lines.map((l, i) => (
          <div className="portal-row" key={i}>
            {l.mode === "expense" ? (
              <>
                <label className="portal-field">
                  Category
                  <input onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, itemName: e.target.value } : x)))} placeholder="COGS" value={l.itemName} />
                </label>
                <label className="portal-field">
                  Amount ($)
                  <input min={0} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, unitCost: e.target.value } : x)))} step={0.01} type="number" value={l.unitCost} />
                </label>
              </>
            ) : (
              <>
                <label className="portal-field">
                  Item
                  <ItemNameField
                    onChange={(itemName) => setLines(lines.map((x, j) => (j === i ? { ...x, itemName } : x)))}
                    onPick={(item: CatalogItem) =>
                      setLines(lines.map((x, j) => (j === i ? { ...x, itemName: item.displayName || item.itemNumber } : x)))
                    }
                    value={l.itemName}
                  />
                </label>
                <label className="portal-field">Description<input onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} value={l.description} /></label>
                <label className="portal-field">Color<input onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, color: e.target.value } : x)))} value={l.color} /></label>
                <label className="portal-field">Size<input onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, size: e.target.value } : x)))} value={l.size} /></label>
                <label className="portal-field">
                  Qty
                  <input min={0} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} type="number" value={l.quantity} />
                </label>
                <label className="portal-field">
                  Unit cost ($)
                  <input min={0} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, unitCost: e.target.value } : x)))} step={0.01} type="number" value={l.unitCost} />
                </label>
              </>
            )}
            <button
              className="portal-link small"
              onClick={() => setLines(lines.map((x, j) => (j === i ? setLineMode(x, l.mode === "item" ? "expense" : "item") : x)))}
              type="button"
            >
              {l.mode === "item" ? "Switch to expense" : "Switch to item"}
            </button>
            <button className="portal-x" onClick={() => setLines(lines.filter((_, j) => j !== i))} title="Remove line" type="button">×</button>
          </div>
        ))}
        <span className="portal-row-actions">
          <button className="portal-link" onClick={() => setLines([...lines, emptyLine("item")])} type="button">+ Add item</button>
          <button className="portal-link" onClick={() => setLines([...lines, emptyLine("expense")])} type="button">+ Add expense</button>
        </span>
      </div>
      <div className="portal-totals"><span>Total</span><span>{money.format(total)}</span></div>

      {purchaseOrder ? (
        <div className="portal-row-actions">
          <a className="portal-btn" href={`/api/portal/purchase-orders/${purchaseOrder.id}/pdf`} rel="noreferrer" target="_blank">
            Export PO PDF
          </a>
        </div>
      ) : null}

      <label className="portal-field">Notes<textarea onChange={(e) => setNotes(e.target.value)} rows={3} value={notes} /></label>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}

      {purchaseOrder ? <PurchaseOrderFilesSection onChanged={onSaved} purchaseOrder={purchaseOrder} /> : null}
    </ModalFrame>
    {managingPresets ? (
      <ShipToAddressesModal close={() => setManagingPresets(false)} onChanged={onPresetsChanged} presets={shipToAddressPresets} />
    ) : null}
    </>
  );
}

/** Drag-and-drop (or click to browse) document uploads for a purchase order -- stored in Files under Purchase Order / PO #GM<n>, created the first time a file lands here. */
function PurchaseOrderFilesSection({ purchaseOrder, onChanged }: { purchaseOrder: PurchaseOrder; onChanged: () => Promise<void> }) {
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [removingId, setRemovingId] = useState<number | null>(null);
  const [sendingId, setSendingId] = useState<number | null>(null);

  async function uploadFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList);
    if (!files.length) return;
    setUploading(true);
    setError("");
    try {
      for (const file of files) {
        const formData = new FormData();
        formData.append("file", file);
        const response = await fetch(`/api/portal/purchase-orders/${purchaseOrder.id}/files`, { method: "POST", body: await fitForm(formData) });
        const data = (await response.json()) as { ok?: boolean; error?: string };
        if (!response.ok || !data.ok) throw new Error(data.error || "Upload failed");
      }
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function removeFile(fileId: number) {
    setRemovingId(fileId);
    setError("");
    try {
      await api("DELETE", `/api/portal/purchase-orders/${purchaseOrder.id}/files/${fileId}`);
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
      await api("POST", `/api/portal/purchase-orders/${purchaseOrder.id}/files/${fileId}/send-to-mercury`);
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
      {purchaseOrder.files.length ? (
        <ul className="portal-file-list">
          {purchaseOrder.files.map((f) => {
            const lastSend = f.mercurySends[0];
            return (
              <li key={f.id}>
                <a href={fileHref(f)} rel="noreferrer" target="_blank">{f.fileName}</a>
                <span className="portal-muted small">{fmtFileSize(f.size)}</span>
                {lastSend ? <span className="portal-pill ok">Sent to Mercury {fmtDate(lastSend.sentAt)}</span> : null}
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
      {purchaseOrder.folderId != null ? (
        <Link className="portal-link" href={`/portal/files/${purchaseOrder.folderId}`}>View in Files →</Link>
      ) : null}
    </div>
  );
}

function ShipToAddressesModal({
  presets,
  close,
  onChanged,
}: {
  presets: ShipToAddressPreset[];
  close: () => void;
  onChanged: () => Promise<void>;
}) {
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");

  async function remove(id: number) {
    setBusyId(id);
    setError("");
    try {
      await api("DELETE", `/api/portal/purchase-orders/ship-to-addresses/${id}`);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't remove that address. Try again.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <ModalFrame
      close={close}
      footer={<button className="portal-btn primary" onClick={close} type="button">Done</button>}
      title="Standard ship-to addresses"
    >
      <p className="portal-hint">
        These show up in the &quot;Use a standard address&quot; dropdown on a purchase order&apos;s Ship to section.
        Save one from there by filling in the Ship to fields and choosing &quot;Save Address&quot;.
      </p>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}
      <ul className="portal-address-list">
        {presets.length ? (
          presets.map((p) => (
            <li key={p.id}>
              <span>
                <strong>{p.label}</strong>
                <span className="portal-muted small"> — {[p.line1, p.city, p.state].filter(Boolean).join(", ")}</span>
              </span>
              <button className="portal-btn small danger" disabled={busyId === p.id} onClick={() => void remove(p.id)} type="button">
                Remove
              </button>
            </li>
          ))
        ) : (
          <li className="portal-muted small">No standard addresses saved yet.</li>
        )}
      </ul>
    </ModalFrame>
  );
}

function VendorsModal({ vendors, close, onChanged }: { vendors: Vendor[]; close: () => void; onChanged: () => Promise<void> }) {
  const [editing, setEditing] = useState<Vendor | "new" | null>(null);

  if (editing) {
    return <VendorEditModal close={() => setEditing(null)} onSaved={onChanged} vendor={editing === "new" ? null : editing} />;
  }

  return (
    <ModalFrame
      close={close}
      footer={<button className="portal-btn primary" onClick={close} type="button">Done</button>}
      title="Vendors"
    >
      <button className="portal-btn" onClick={() => setEditing("new")} type="button">Add vendor</button>
      <ul className="portal-address-list">
        {vendors.length ? (
          vendors.map((v) => (
            <li key={v.id}>
              <button className="portal-link" onClick={() => setEditing(v)} type="button">{v.name}</button>
              {v.contactName ? <span className="portal-muted small"> — {v.contactName}</span> : null}
            </li>
          ))
        ) : (
          <li className="portal-muted small">No vendors yet.</li>
        )}
      </ul>
    </ModalFrame>
  );
}

function VendorEditModal({ vendor, close, onSaved }: { vendor: Vendor | null; close: () => void; onSaved: () => Promise<void> }) {
  const [form, setForm] = useState({
    name: vendor?.name || "",
    contactName: vendor?.contactName || "",
    email: vendor?.email || "",
    phone: vendor?.phone || "",
    address: vendor?.address || { name: "", line1: "", line2: "", city: "", state: "", zip: "", country: "US" },
    notes: vendor?.notes || "",
  });
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const { busy, error, setError, submit } = useSubmit(async () => {
    await onSaved();
    close();
  });

  const lastZipLookup = useRef("");
  const [zipStatus, setZipStatus] = useState<"idle" | "looking" | "miss">("idle");

  async function lookupZip() {
    const zip = form.address.zip.trim();
    if (!/^\d{5}$/.test(zip) || zip === lastZipLookup.current) return;
    lastZipLookup.current = zip;
    setZipStatus("looking");
    try {
      const res = await api<{ city: string; state: string }>("GET", `/api/portal/zip-lookup?zip=${zip}`);
      setForm((f) => ({ ...f, address: { ...f.address, zip, city: res.city || f.address.city, state: res.state || f.address.state } }));
      setZipStatus("idle");
    } catch {
      setZipStatus("miss");
    }
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return setError("Give the vendor a name.");
    void submit(() => (vendor ? api("PATCH", `/api/portal/vendors/${vendor.id}`, form) : api("POST", "/api/portal/vendors", form)));
  }

  return (
    <ModalFrame
      close={close}
      footer={
        <>
          {vendor ? (
            confirmingDelete ? (
              <span className="portal-row-actions push-left">
                <span className="portal-muted small">Delete this vendor?</span>
                <button
                  className="portal-btn small danger"
                  disabled={busy}
                  onClick={() => void submit(() => api("DELETE", `/api/portal/vendors/${vendor.id}`))}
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
          <button className="portal-btn primary" disabled={busy} onClick={save} type="button">{vendor ? "Save" : "Add vendor"}</button>
        </>
      }
      title={vendor ? vendor.name || "Untitled vendor" : "New vendor"}
    >
      <label className="portal-field">Vendor name<input autoFocus onChange={(e) => setForm({ ...form, name: e.target.value })} value={form.name} /></label>
      <div className="portal-row">
        <label className="portal-field">Contact name<input onChange={(e) => setForm({ ...form, contactName: e.target.value })} value={form.contactName} /></label>
        <label className="portal-field">Email<input onChange={(e) => setForm({ ...form, email: e.target.value })} type="email" value={form.email} /></label>
        <label className="portal-field">Phone<input onBlur={(e) => setForm({ ...form, phone: formatPhone(e.target.value) })} onChange={(e) => setForm({ ...form, phone: e.target.value })} value={form.phone} /></label>
      </div>
      <label className="portal-field">Address line 1<input onChange={(e) => setForm({ ...form, address: { ...form.address, line1: e.target.value } })} value={form.address.line1} /></label>
      <label className="portal-field">Address line 2<input onChange={(e) => setForm({ ...form, address: { ...form.address, line2: e.target.value } })} value={form.address.line2} /></label>
      <div className="portal-row">
        <label className="portal-field">
          Zip<input inputMode="numeric" onBlur={lookupZip} onChange={(e) => setForm({ ...form, address: { ...form.address, zip: e.target.value } })} value={form.address.zip} />
        </label>
        <label className="portal-field">City<input onChange={(e) => setForm({ ...form, address: { ...form.address, city: e.target.value } })} value={form.address.city} /></label>
        <label className="portal-field">State<input onChange={(e) => setForm({ ...form, address: { ...form.address, state: e.target.value } })} value={form.address.state} /></label>
      </div>
      {zipStatus === "miss" ? <p className="portal-hint">Couldn&apos;t look up that ZIP code -- enter the city and state yourself.</p> : null}
      <label className="portal-field">Notes<textarea onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={3} value={form.notes} /></label>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}
    </ModalFrame>
  );
}
