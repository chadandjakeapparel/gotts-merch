"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { api } from "./api";

type SalesTaxState = "FL" | "NY";
type SalesTaxMode = "off" | "live";

type SalesTaxStateSetting = {
  state: SalesTaxState;
  mode: SalesTaxMode;
  registrationNumber: string;
  registrationEffectiveDate: string | null;
  switchedBy: string | null;
  switchedAt: string | null;
};

type SalesTaxModeChange = {
  id: number;
  state: SalesTaxState;
  oldMode: SalesTaxMode;
  newMode: SalesTaxMode;
  registrationNumber: string;
  registrationEffectiveDate: string | null;
  changedBy: string;
  changedAt: string;
  reason: string;
};

type ShippingAvoidable = "yes" | "no" | "unknown";

type SalesTaxShippingPolicy = {
  state: SalesTaxState;
  customerCanAvoidShipping: ShippingAvoidable;
  updatedBy: string | null;
  updatedAt: string | null;
};

type TaxExemption = {
  id: number;
  customerId: number;
  customerName: string;
  customerActive: boolean;
  state: SalesTaxState;
  certificateType: string;
  certificateNumber: string;
  validFrom: string | null;
  validTo: string | null;
  documentUrl: string;
  documentName: string;
  verifiedBy: string | null;
  verifiedAt: string | null;
};

const STATE_LABEL: Record<SalesTaxState, string> = { FL: "Florida", NY: "New York" };

function fmtDate(value: string | null) {
  if (!value) return "";
  const d = new Date(value.length <= 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function StateCard({
  setting,
  shippingPolicy,
  onChanged,
  onShippingPolicyChanged,
}: {
  setting: SalesTaxStateSetting;
  shippingPolicy?: SalesTaxShippingPolicy;
  onChanged: (next: SalesTaxStateSetting) => void;
  onShippingPolicyChanged: (next: SalesTaxShippingPolicy) => void;
}) {
  const [registrationNumber, setRegistrationNumber] = useState(setting.registrationNumber);
  const [effectiveDate, setEffectiveDate] = useState(setting.registrationEffectiveDate || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmingLive, setConfirmingLive] = useState(false);
  const [shipBusy, setShipBusy] = useState(false);

  async function setShippingPolicy(value: ShippingAvoidable) {
    setShipBusy(true);
    setError("");
    try {
      const res = await api<{ policy: SalesTaxShippingPolicy }>("PATCH", "/api/portal/admin/sales-tax", {
        state: setting.state,
        action: "shipping_policy",
        customerCanAvoidShipping: value,
      });
      onShippingPolicyChanged(res.policy);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save that.");
    } finally {
      setShipBusy(false);
    }
  }

  const dirty = registrationNumber !== setting.registrationNumber || effectiveDate !== (setting.registrationEffectiveDate || "");
  const canGoLive = Boolean(registrationNumber.trim() && effectiveDate);

  async function saveRegistration() {
    setBusy(true);
    setError("");
    try {
      const res = await api<{ setting: SalesTaxStateSetting }>("PATCH", "/api/portal/admin/sales-tax", {
        state: setting.state,
        action: "registration",
        registrationNumber,
        registrationEffectiveDate: effectiveDate || null,
      });
      onChanged(res.setting);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save that.");
    } finally {
      setBusy(false);
    }
  }

  async function setMode(mode: SalesTaxMode) {
    setBusy(true);
    setError("");
    try {
      const res = await api<{ setting: SalesTaxStateSetting }>("PATCH", "/api/portal/admin/sales-tax", {
        state: setting.state,
        action: "mode",
        mode,
        registrationNumber,
        registrationEffectiveDate: effectiveDate || null,
      });
      onChanged(res.setting);
      setConfirmingLive(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't change that.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="portal-panel">
      <div className="portal-panel-head">
        <h2>{STATE_LABEL[setting.state]}</h2>
        <span className={`portal-pill ${setting.mode === "live" ? "ok" : ""}`}>
          {setting.mode === "live" ? "Live -- collecting tax" : "Off -- not collecting"}
        </span>
      </div>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}
      <div className="portal-row">
        <label className="portal-field">
          Registration / permit number
          <input disabled={busy} onChange={(e) => setRegistrationNumber(e.target.value)} value={registrationNumber} />
        </label>
        <label className="portal-field">
          Effective date
          <input disabled={busy} onChange={(e) => setEffectiveDate(e.target.value)} type="date" value={effectiveDate} />
        </label>
      </div>
      {dirty ? (
        <button className="portal-btn" disabled={busy} onClick={() => void saveRegistration()} type="button">
          Save registration info
        </button>
      ) : null}

      {setting.mode === "off" ? (
        confirmingLive ? (
          <div className="portal-row-actions">
            <span className="portal-muted small">
              This will start charging {STATE_LABEL[setting.state]} customers real sales tax on invoices dated on or
              after {fmtDate(effectiveDate)}. Confirm you&apos;re actually registered and ready.
            </span>
            <button className="portal-btn danger" disabled={busy} onClick={() => void setMode("live")} type="button">
              Go live
            </button>
            <button className="portal-btn" onClick={() => setConfirmingLive(false)} type="button">Cancel</button>
          </div>
        ) : (
          <button className="portal-btn primary" disabled={busy || dirty || !canGoLive} onClick={() => setConfirmingLive(true)} type="button">
            Go live
          </button>
        )
      ) : (
        <button className="portal-btn danger" disabled={busy} onClick={() => void setMode("off")} type="button">
          Turn off
        </button>
      )}
      {setting.mode === "off" && !canGoLive ? (
        <p className="portal-hint">Needs a registration number and an effective date on file before this can go live.</p>
      ) : null}
      {setting.switchedBy ? (
        <p className="portal-muted small">Last changed by {setting.switchedBy} on {fmtDate(setting.switchedAt)}.</p>
      ) : null}

      {setting.state === "FL" && shippingPolicy ? (
        <div className="portal-row" style={{ marginTop: "1rem", borderTop: "1px solid var(--p-border)", paddingTop: "1rem" }}>
          <label className="portal-field">
            Can a Florida customer avoid the shipping charge (e.g. in-store pickup is offered)?
            <select
              disabled={shipBusy}
              onChange={(e) => void setShippingPolicy(e.target.value as ShippingAvoidable)}
              value={shippingPolicy.customerCanAvoidShipping}
            >
              <option value="unknown">Not sure yet</option>
              <option value="yes">Yes, pickup/alternative is offered</option>
              <option value="no">No, shipping is unavoidable</option>
            </select>
          </label>
          <p className="portal-hint">
            FL only taxes a separately-stated shipping charge when the customer could have avoided it. &quot;Not sure
            yet&quot; is treated like &quot;no&quot; (shipping stays taxable) and flagged on every estimate until this is set.
          </p>
        </div>
      ) : null}
    </section>
  );
}

function daysUntil(date: string): number {
  const ms = new Date(`${date}T00:00:00`).getTime() - new Date(new Date().toDateString()).getTime();
  return Math.round(ms / 86400000);
}

function exemptionStatus(ex: TaxExemption): { label: string; pillClass: string } {
  if (ex.validTo) {
    const days = daysUntil(ex.validTo);
    if (days < 0) return { label: `Expired ${fmtDate(ex.validTo)}`, pillClass: "out" };
    if (days <= 30) return { label: `Expires in ${days}d`, pillClass: "low" };
  }
  if (!ex.verifiedBy) return { label: "Needs review", pillClass: "low" };
  return { label: `Verified by ${ex.verifiedBy}`, pillClass: "ok" };
}

type ExemptionStatusFilter = "all" | "needs_review" | "expiring" | "expired" | "verified";

function ExemptionsPanel({ initialExemptions }: { initialExemptions: TaxExemption[] }) {
  const [exemptions, setExemptions] = useState(initialExemptions);
  const [stateFilter, setStateFilter] = useState<"all" | SalesTaxState>("all");
  const [statusFilter, setStatusFilter] = useState<ExemptionStatusFilter>("all");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [error, setError] = useState("");

  async function reload() {
    const res = await api<{ exemptions: TaxExemption[] }>("GET", "/api/portal/admin/sales-tax");
    setExemptions(res.exemptions);
  }

  async function run(id: number, task: () => Promise<void>) {
    setBusyId(id);
    setError("");
    try {
      await task();
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work. Try again.");
    } finally {
      setBusyId(null);
      setConfirming(null);
    }
  }

  function setVerified(ex: TaxExemption, verified: boolean) {
    void run(ex.id, async () => {
      const formData = new FormData();
      formData.append("action", verified ? "verify" : "unverify");
      const response = await fetch(`/api/portal/customers/${ex.customerId}/tax-exemptions/${ex.id}`, { method: "PATCH", body: formData });
      const data = (await response.json().catch(() => ({ ok: false }))) as { ok: boolean; error?: string };
      if (!data.ok) throw new Error(data.error || "That change couldn't be saved. Try again.");
    });
  }

  function removeExemption(ex: TaxExemption) {
    void run(ex.id, async () => {
      await api("DELETE", `/api/portal/customers/${ex.customerId}/tax-exemptions/${ex.id}`);
    });
  }

  const filtered = useMemo(() => {
    return exemptions.filter((ex) => {
      if (stateFilter !== "all" && ex.state !== stateFilter) return false;
      if (statusFilter === "all") return true;
      const days = ex.validTo ? daysUntil(ex.validTo) : null;
      if (statusFilter === "expired") return days !== null && days < 0;
      if (statusFilter === "expiring") return days !== null && days >= 0 && days <= 30;
      if (statusFilter === "needs_review") return !ex.verifiedBy;
      if (statusFilter === "verified") return Boolean(ex.verifiedBy) && (days === null || days > 30);
      return true;
    });
  }, [exemptions, stateFilter, statusFilter]);

  const expiredCount = exemptions.filter((ex) => ex.validTo && daysUntil(ex.validTo) < 0).length;
  const expiringCount = exemptions.filter((ex) => ex.validTo && daysUntil(ex.validTo) >= 0 && daysUntil(ex.validTo) <= 30).length;
  const needsReviewCount = exemptions.filter((ex) => !ex.verifiedBy).length;

  return (
    <section className="portal-panel">
      <div className="portal-panel-head">
        <h2>Tax Exemption Certificates</h2>
        <span className="portal-muted small">{exemptions.length} on file across all customers</span>
      </div>
      <p className="portal-hint">
        Every customer&apos;s claimed exemption in one place. Add, verify, or remove a certificate from a customer&apos;s
        own page -- this is for finding what&apos;s expiring or still unverified without opening each one.
      </p>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}

      <div className="portal-row-actions">
        {expiredCount ? <span className="portal-pill out">{expiredCount} expired</span> : null}
        {expiringCount ? <span className="portal-pill low">{expiringCount} expiring within 30 days</span> : null}
        {needsReviewCount ? <span className="portal-pill low">{needsReviewCount} needs review</span> : null}
        {!expiredCount && !expiringCount && !needsReviewCount && exemptions.length ? <span className="portal-pill ok">All current and verified</span> : null}
      </div>

      <div className="portal-row">
        <label className="portal-field">
          State
          <select onChange={(e) => setStateFilter(e.target.value as "all" | SalesTaxState)} value={stateFilter}>
            <option value="all">All</option>
            <option value="FL">Florida</option>
            <option value="NY">New York</option>
          </select>
        </label>
        <label className="portal-field">
          Status
          <select onChange={(e) => setStatusFilter(e.target.value as ExemptionStatusFilter)} value={statusFilter}>
            <option value="all">All</option>
            <option value="needs_review">Needs review</option>
            <option value="expiring">Expiring within 30 days</option>
            <option value="expired">Expired</option>
            <option value="verified">Verified &amp; current</option>
          </select>
        </label>
      </div>

      {filtered.length ? (
        <div className="portal-table-wrap">
          <table className="portal-table compact">
            <thead>
              <tr>
                <th>Customer</th>
                <th>State</th>
                <th>Type</th>
                <th>Number</th>
                <th>Valid</th>
                <th>Certificate</th>
                <th>Status</th>
                <th className="r"><span className="portal-sr">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((ex) => {
                const status = exemptionStatus(ex);
                const busy = busyId === ex.id;
                return (
                  <tr key={ex.id}>
                    <td>
                      <Link className="portal-link" href={`/portal/customers/${ex.customerId}`}>
                        {ex.customerName}
                      </Link>
                      {!ex.customerActive ? <span className="portal-muted small"> (inactive)</span> : null}
                    </td>
                    <td>{ex.state}</td>
                    <td>{ex.certificateType || "--"}</td>
                    <td>{ex.certificateNumber || "--"}</td>
                    <td>
                      {ex.validFrom ? fmtDate(ex.validFrom) : "--"}
                      {ex.validTo ? ` – ${fmtDate(ex.validTo)}` : ""}
                    </td>
                    <td>
                      {ex.documentUrl ? (
                        <a className="portal-link" href={ex.documentUrl} rel="noreferrer" target="_blank">
                          {ex.documentName || "View file"}
                        </a>
                      ) : (
                        <span className="portal-muted small">Not uploaded</span>
                      )}
                    </td>
                    <td><span className={`portal-pill ${status.pillClass}`}>{status.label}</span></td>
                    <td className="r">
                      {confirming === ex.id ? (
                        <span className="portal-row-actions">
                          <button className="portal-btn small danger" disabled={busy} onClick={() => removeExemption(ex)} type="button">
                            Remove
                          </button>
                          <button className="portal-btn small" onClick={() => setConfirming(null)} type="button">Keep</button>
                        </span>
                      ) : (
                        <span className="portal-row-actions">
                          {ex.verifiedBy ? (
                            <button className="portal-btn small" disabled={busy} onClick={() => setVerified(ex, false)} type="button">
                              Un-verify
                            </button>
                          ) : (
                            <button className="portal-btn small primary" disabled={busy} onClick={() => setVerified(ex, true)} type="button">
                              Mark verified
                            </button>
                          )}
                          <button className="portal-btn small danger" onClick={() => setConfirming(ex.id)} type="button">Remove</button>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="portal-muted small">{exemptions.length ? "Nothing matches that filter." : "No exemption certificates on file yet."}</p>
      )}
    </section>
  );
}

export function SalesTaxApp({
  initialSettings,
  initialChanges,
  initialShippingPolicies,
  initialExemptions,
}: {
  initialSettings: SalesTaxStateSetting[];
  initialChanges: SalesTaxModeChange[];
  initialShippingPolicies: SalesTaxShippingPolicy[];
  initialExemptions: TaxExemption[];
}) {
  const [settings, setSettings] = useState(initialSettings);
  const [changes, setChanges] = useState(initialChanges);
  const [shippingPolicies, setShippingPolicies] = useState(initialShippingPolicies);

  function applyChange(next: SalesTaxStateSetting) {
    setSettings((prev) => prev.map((s) => (s.state === next.state ? next : s)));
    void api<{ changes: SalesTaxModeChange[] }>("GET", "/api/portal/admin/sales-tax").then((res) => setChanges(res.changes));
  }

  function applyShippingPolicy(next: SalesTaxShippingPolicy) {
    setShippingPolicies((prev) => prev.map((p) => (p.state === next.state ? next : p)));
  }

  return (
    <div className="portal-crm">
      <div className="portal-title-row">
        <div>
          <span className="portal-eyebrow">Staff</span>
          <h1>Sales Tax</h1>
        </div>
      </div>
      <p className="portal-hint">
        Florida and New York only, for now. Off means no tax is calculated or added to any invoice or checkout for
        that state. Going live requires a registration number and effective date on file, and only an admin can flip
        the switch -- it then taxes invoices dated on or after that date.
      </p>

      {settings.map((s) => (
        <StateCard
          key={s.state}
          onChanged={applyChange}
          onShippingPolicyChanged={applyShippingPolicy}
          setting={s}
          shippingPolicy={shippingPolicies.find((p) => p.state === s.state)}
        />
      ))}

      <ExemptionsPanel initialExemptions={initialExemptions} />

      <section className="portal-panel">
        <div className="portal-panel-head"><h2>Change log</h2></div>
        {changes.length ? (
          <div className="portal-table-wrap">
            <table className="portal-table compact">
              <thead>
                <tr><th>State</th><th>Change</th><th>Registration</th><th>By</th><th>When</th></tr>
              </thead>
              <tbody>
                {changes.map((c) => (
                  <tr key={c.id}>
                    <td>{STATE_LABEL[c.state]}</td>
                    <td>{c.oldMode === c.newMode ? "Registration updated" : `${c.oldMode} → ${c.newMode}`}</td>
                    <td>{c.registrationNumber || <span className="portal-muted">None</span>} {c.registrationEffectiveDate ? `(eff. ${fmtDate(c.registrationEffectiveDate)})` : ""}</td>
                    <td>{c.changedBy}</td>
                    <td>{fmtDate(c.changedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="portal-muted small">No changes yet.</p>
        )}
      </section>
    </div>
  );
}
