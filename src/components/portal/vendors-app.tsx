"use client";

import { useEffect, useRef, useState } from "react";
import type { PurchaseOrder, Vendor } from "@/lib/portal/types";
import { api } from "./api";
import { COUNTRIES } from "./countries";
import { formatPhone } from "./phone";
import { fmtDate, poLabel, poTotal, STATUS_LABEL } from "./purchase-orders-app";

type MercuryBooksVendor = { name: string; recipientId: string; counterpartyId: string | null };

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** All purchase orders placed with this vendor, newest first -- self-fetched since the Vendors page doesn't otherwise load purchase order data. */
function VendorPurchaseOrdersSection({ vendorId }: { vendorId: number }) {
  const [loaded, setLoaded] = useState(false);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    api<{ purchaseOrders: PurchaseOrder[] }>("GET", "/api/portal/purchase-orders")
      .then((res) => {
        if (cancelled) return;
        setPurchaseOrders(res.purchaseOrders.filter((po) => po.vendorId === vendorId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      })
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : "Couldn't load this vendor's purchase orders."))
      .finally(() => !cancelled && setLoaded(true));
    return () => {
      cancelled = true;
    };
  }, [vendorId]);

  return (
    <div className="portal-files-section">
      <span className="portal-eyebrow">Purchase orders</span>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}
      {purchaseOrders.length ? (
        <div className="portal-table-wrap">
          <table className="portal-table">
            <thead>
              <tr>
                <th>PO #</th>
                <th>Status</th>
                <th>Billed</th>
                <th className="r">Total</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {purchaseOrders.map((po) => (
                <tr key={po.id}>
                  <td>{poLabel(po.poNumber)}</td>
                  <td>{STATUS_LABEL[po.status]}</td>
                  <td>{po.billed ? "Yes" : "No"}</td>
                  <td className="r">{money.format(poTotal(po))}</td>
                  <td>{fmtDate(po.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : loaded ? (
        <p className="portal-muted small">No purchase orders for this vendor yet.</p>
      ) : (
        <p className="portal-muted small">Loading…</p>
      )}
    </div>
  );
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

export function VendorsApp({ initialVendors, loadError }: { initialVendors: Vendor[]; loadError: string }) {
  const [vendors, setVendors] = useState(initialVendors);
  const [error, setError] = useState(loadError);
  const [editing, setEditing] = useState<Vendor | "new" | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const [syncHadErrors, setSyncHadErrors] = useState(false);

  const reload = async () => {
    try {
      const res = await api<{ vendors: Vendor[] }>("GET", "/api/portal/vendors");
      setVendors(res.vendors);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Vendors couldn't be loaded.");
    }
  };

  /** Auto-links every vendor whose name matches, exactly and uniquely, a Mercury Books vendor -- anything left over needs a manual pick in that vendor's own edit modal. */
  async function syncToMercury() {
    setSyncing(true);
    setSyncMessage("");
    setError("");
    try {
      const res = await api<{
        linked: { vendorId: number; vendorName: string }[];
        unmatched: { vendorId: number; vendorName: string; reason: string }[];
        mercuryVendorCount: number;
      }>("POST", "/api/portal/vendors/sync-mercury");
      setSyncHadErrors(res.unmatched.length > 0);
      const mercuryNote = res.mercuryVendorCount
        ? `(Mercury has ${res.mercuryVendorCount} vendor${res.mercuryVendorCount === 1 ? "" : "s"} on file to match against.)`
        : "Mercury Books has no vendors on file yet -- a vendor only shows up there once it's been used as a recipient on a payment or bill inside Mercury itself.";
      setSyncMessage(
        res.unmatched.length
          ? `Linked ${res.linked.length} ${res.linked.length === 1 ? "vendor" : "vendors"} to Mercury. ${res.unmatched.length} need a manual pick: ${res.unmatched
              .map((u) => `${u.vendorName} (${u.reason})`)
              .join("; ")} ${mercuryNote}`
          : res.linked.length
            ? `Linked ${res.linked.length} ${res.linked.length === 1 ? "vendor" : "vendors"} to Mercury.`
            : `Every vendor is already linked or has no match in Mercury. ${mercuryNote}`,
      );
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The Mercury sync couldn't be completed.");
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="portal-admin">
      <div className="portal-title-row">
        <div>
          <span className="portal-eyebrow">Staff</span>
          <h1>Vendors</h1>
        </div>
        <span className="portal-row-actions">
          <button className="portal-btn" disabled={syncing} onClick={() => void syncToMercury()} type="button">
            {syncing ? "Syncing…" : "Sync to Mercury"}
          </button>
          <button className="portal-btn primary" onClick={() => setEditing("new")} type="button">Add vendor</button>
        </span>
      </div>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}
      {syncMessage ? <p className={`portal-msg ${syncHadErrors ? "warn" : "ok"}`}>{syncMessage}</p> : null}

      <section className="portal-panel">
        <div className="portal-table-wrap">
          <table className="portal-table">
            <thead>
              <tr><th>Name</th><th>Contact</th><th>Email</th><th>Phone</th><th>City, State</th><th>Mercury</th></tr>
            </thead>
            <tbody>
              {vendors.length ? (
                vendors.map((v) => (
                  <tr key={v.id}>
                    <td><button className="portal-link" onClick={() => setEditing(v)} type="button">{v.name || "Untitled vendor"}</button></td>
                    <td>{v.contactName || <span className="portal-muted">—</span>}</td>
                    <td>{v.email || <span className="portal-muted">—</span>}</td>
                    <td>{v.phone || <span className="portal-muted">—</span>}</td>
                    <td>{[v.address.city, v.address.state].filter(Boolean).join(", ") || <span className="portal-muted">—</span>}</td>
                    <td><span className={`portal-pill ${v.mercuryRecipientId ? "ok" : "warn"}`}>{v.mercuryRecipientId ? "Synced" : "Not synced"}</span></td>
                  </tr>
                ))
              ) : (
                <tr><td className="portal-muted" colSpan={6}>No vendors yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {editing ? (
        <VendorEditModal close={() => setEditing(null)} onSaved={reload} vendor={editing === "new" ? null : editing} />
      ) : null}
    </div>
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
    if (form.address.country !== "US") return;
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
      {vendor ? (
        <p className="portal-muted small">
          {vendor.mercuryRecipientId ? `Synced to Mercury (${vendor.mercuryVendorName})` : "Not synced to Mercury"}
        </p>
      ) : null}
      <label className="portal-field">Vendor name<input autoFocus onChange={(e) => setForm({ ...form, name: e.target.value })} value={form.name} /></label>
      <div className="portal-row">
        <label className="portal-field">Contact name<input onChange={(e) => setForm({ ...form, contactName: e.target.value })} value={form.contactName} /></label>
        <label className="portal-field">Email<input onChange={(e) => setForm({ ...form, email: e.target.value })} type="email" value={form.email} /></label>
        <label className="portal-field">Phone<input onBlur={(e) => setForm({ ...form, phone: formatPhone(e.target.value) })} onChange={(e) => setForm({ ...form, phone: e.target.value })} value={form.phone} /></label>
      </div>
      <label className="portal-field">Address line 1<input onChange={(e) => setForm({ ...form, address: { ...form.address, line1: e.target.value } })} value={form.address.line1} /></label>
      <label className="portal-field">Address line 2<input onChange={(e) => setForm({ ...form, address: { ...form.address, line2: e.target.value } })} value={form.address.line2} /></label>
      <label className="portal-field">
        Country
        <select onChange={(e) => setForm({ ...form, address: { ...form.address, country: e.target.value } })} value={form.address.country}>
          {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </select>
      </label>
      <div className="portal-row">
        <label className="portal-field">
          {form.address.country === "US" ? "Zip" : "Postal code"}
          <input inputMode={form.address.country === "US" ? "numeric" : "text"} onBlur={lookupZip} onChange={(e) => setForm({ ...form, address: { ...form.address, zip: e.target.value } })} value={form.address.zip} />
        </label>
        <label className="portal-field">City<input onChange={(e) => setForm({ ...form, address: { ...form.address, city: e.target.value } })} value={form.address.city} /></label>
        <label className="portal-field">{form.address.country === "US" ? "State" : "State / Province"}<input onChange={(e) => setForm({ ...form, address: { ...form.address, state: e.target.value } })} value={form.address.state} /></label>
      </div>
      {zipStatus === "miss" ? <p className="portal-hint">Couldn&apos;t look up that ZIP code -- enter the city and state yourself.</p> : null}
      <label className="portal-field">Notes<textarea onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={3} value={form.notes} /></label>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}

      {vendor ? (
        <>
          <MercuryVendorLinkSection onChanged={onSaved} vendor={vendor} />
          <VendorPurchaseOrdersSection vendorId={vendor.id} />
        </>
      ) : (
        <p className="portal-hint">Save the vendor first, then link it to Mercury Books and see its purchase orders.</p>
      )}
    </ModalFrame>
  );
}

/** Lets staff pick which existing Mercury Books vendor this one corresponds to -- Mercury's API can't create a vendor, only list ones already there (set up as a recipient, used once in Books). Bills for a vendor with no link just can't sync to Mercury until one's picked. */
function MercuryVendorLinkSection({ vendor, onChanged }: { vendor: Vendor; onChanged: () => Promise<void> }) {
  const [options, setOptions] = useState<MercuryBooksVendor[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [recipientId, setRecipientId] = useState(vendor.mercuryRecipientId || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    api<{ vendors: MercuryBooksVendor[] }>("GET", "/api/portal/vendors/mercury-vendors")
      .then((res) => !cancelled && setOptions(res.vendors))
      .catch((err) => !cancelled && setLoadError(err instanceof Error ? err.message : "Couldn't load Mercury's vendor list."));
    return () => {
      cancelled = true;
    };
  }, []);

  async function save() {
    setBusy(true);
    setError("");
    try {
      const picked = options?.find((v) => v.recipientId === recipientId) || null;
      await api("PATCH", `/api/portal/vendors/${vendor.id}/mercury-link`, picked
        ? { recipientId: picked.recipientId, counterpartyId: picked.counterpartyId, name: picked.name }
        : { recipientId: "" });
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save that link.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="portal-files-section">
      <span className="portal-eyebrow">Mercury Books vendor</span>
      {vendor.mercuryVendorName ? (
        <p className="portal-hint">Linked to <strong>{vendor.mercuryVendorName}</strong> in Mercury. This vendor&apos;s bills post there when synced.</p>
      ) : (
        <p className="portal-hint">Not linked yet -- this vendor&apos;s bills can&apos;t post to Mercury Books until it is.</p>
      )}
      {loadError ? <p className="portal-msg err" role="alert">{loadError}</p> : null}
      <div className="portal-row">
        <label className="portal-field">
          Mercury vendor
          <select disabled={!options} onChange={(e) => setRecipientId(e.target.value)} value={recipientId}>
            <option value="">— Not linked —</option>
            {(options || [])
              .slice()
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((v) => <option key={v.recipientId} value={v.recipientId}>{v.name}</option>)}
          </select>
        </label>
        <button className="portal-btn" disabled={busy || recipientId === (vendor.mercuryRecipientId || "")} onClick={() => void save()} type="button">
          {busy ? "Saving…" : "Save link"}
        </button>
      </div>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}
    </div>
  );
}
