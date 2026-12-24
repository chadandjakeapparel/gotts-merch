"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { ClientSummary, Customer, Job, JobPaymentProvider, PortalUserAccess, SalesRep, Task } from "@/lib/portal/types";
import { api } from "./api";
import { CopyField } from "./admin-app";
import { addressSummary, CustomerModal, customerTitle, PAYMENT_TERMS_LABEL } from "./customers-app";
import { JobModal } from "./jobs-app";
import { type StaffOption } from "./tasks-app";

const count = new Intl.NumberFormat("en-US");

const JOB_STATUS_LABEL: Record<Job["status"], string> = {
  pending: "Pending",
  in_production: "In Production",
  ready: "Ready to Ship/Pickup",
  delivered: "Delivered",
};

function fmtDate(value: string) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/** Parses a "YYYY-MM-DD" date as a local date, so it never shifts a day off in formatting. */
function fmtInHandDate(value: string) {
  if (!value) return "";
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return value;
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="portal-copy">
      <span className="portal-eyebrow">{label}</span>
      <span>{value || <span className="portal-muted">Not set</span>}</span>
    </div>
  );
}

/** The customer's own portal logins -- lets them sign in to see their inventory and orders. */
function CredentialsSection({ customerId }: { customerId: number }) {
  const [loaded, setLoaded] = useState(false);
  const [logins, setLogins] = useState<PortalUserAccess[]>([]);
  const [unlinkedClients, setUnlinkedClients] = useState<ClientSummary[]>([]);
  const [linkClientId, setLinkClientId] = useState("");
  const [origin, setOrigin] = useState("");
  const [error, setError] = useState("");
  const [secret, setSecret] = useState<{ email: string; password: string } | null>(null);
  const [newLogin, setNewLogin] = useState({ email: "", name: "" });
  const [grantEmail, setGrantEmail] = useState("");
  const [editingUser, setEditingUser] = useState<{ id: number; name: string } | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => setOrigin(window.location.origin), []);

  const reload = async () => {
    const res = await api<{ clientId: number | null; logins: PortalUserAccess[]; unlinkedClients: ClientSummary[] }>(
      "GET",
      `/api/portal/customers/${customerId}/credentials`,
    );
    setLogins(res.logins);
    setUnlinkedClients(res.unlinkedClients);
    setLoaded(true);
  };

  useEffect(() => {
    void reload();
    // Only on mount: later refreshes are triggered by this section's own actions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId]);

  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await task();
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="portal-panel">
      <div className="portal-panel-head"><h2>Credentials</h2></div>

      {secret ? (
        <div className="portal-secret" role="status">
          <p>
            Send these to <strong>{secret.email}</strong>. The temporary password is shown only once, and they&apos;ll be
            asked to choose their own when they first sign in.
          </p>
          <div className="portal-row">
            <CopyField label="Sign-in page" value={`${origin}/portal/login`} />
            <CopyField label="Temporary password" value={secret.password} />
          </div>
          <button className="portal-btn small" onClick={() => setSecret(null)} type="button">Done</button>
        </div>
      ) : null}

      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}

      {unlinkedClients.length ? (
        <>
          <form
            className="portal-link-existing"
            onSubmit={(e) => {
              e.preventDefault();
              if (!linkClientId) return;
              void run(async () => {
                await api("POST", `/api/portal/customers/${customerId}/credentials/link`, { clientId: Number(linkClientId) });
                setLinkClientId("");
              });
            }}
          >
            <label className="portal-field">
              Already set up elsewhere? Link an existing login
              <select onChange={(e) => setLinkClientId(e.target.value)} value={linkClientId}>
                <option value="">Choose a client…</option>
                {unlinkedClients.map((c) => (
                  <option key={c.id} value={c.id}>{c.name} ({c.userCount} {c.userCount === 1 ? "login" : "logins"})</option>
                ))}
              </select>
            </label>
            <button className="portal-btn" disabled={busy || !linkClientId} type="submit">Link</button>
          </form>
          <p className="portal-hint portal-login-add-hint">
            Links a client set up before this page existed (e.g. from Admin → Client Logins) so its logins show up here too.
          </p>
        </>
      ) : null}

      <form
        className="portal-login-add"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const res = await api<{ email: string; password: string }>(
              "POST",
              `/api/portal/customers/${customerId}/credentials`,
              newLogin,
            );
            setSecret(res);
            setNewLogin({ email: "", name: "" });
          });
        }}
      >
        <label className="portal-field">
          Email
          <input onChange={(e) => setNewLogin({ ...newLogin, email: e.target.value })} required type="email" value={newLogin.email} />
        </label>
        <label className="portal-field">
          Name
          <input onChange={(e) => setNewLogin({ ...newLogin, name: e.target.value })} value={newLogin.name} />
        </label>
        <button className="portal-btn primary" disabled={busy} type="submit">Create login</button>
      </form>

      <form
        className="portal-login-add"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await api("POST", `/api/portal/customers/${customerId}/credentials/grant`, { email: grantEmail });
            setGrantEmail("");
          });
        }}
      >
        <label className="portal-field">
          Give an existing login access to this customer too
          <input
            onChange={(e) => setGrantEmail(e.target.value)}
            placeholder="their-email@example.com"
            required
            type="email"
            value={grantEmail}
          />
        </label>
        <button className="portal-btn" disabled={busy || !grantEmail} type="submit">Grant access</button>
      </form>
      <p className="portal-hint portal-login-add-hint">
        For a login that already signs in to a different customer (e.g. the same person&apos;s other business) --
        they&apos;ll be able to switch between both from one login, instead of needing a second email.
      </p>

      {logins.length ? (
        <div className="portal-table-wrap">
          <table className="portal-table compact">
            <thead>
              <tr><th>Email</th><th>Name</th><th>Last sign-in</th><th className="r"><span className="portal-sr">Actions</span></th></tr>
            </thead>
            <tbody>
              {logins.map((u) => (
                <tr key={u.id}>
                  <td>
                    {u.email}
                    {u.mustChangePassword ? <span className="portal-pill low">Temporary password</span> : null}
                    {u.access === "granted" ? <span className="portal-pill ok">Granted access</span> : null}
                  </td>
                  <td>
                    {u.access === "granted" ? (
                      u.name
                    ) : editingUser?.id === u.id ? (
                      <span className="portal-inline">
                        <input autoFocus onChange={(e) => setEditingUser({ id: u.id, name: e.target.value })} value={editingUser.name} />
                        <button
                          className="portal-btn small primary"
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              await api("PATCH", `/api/portal/customers/${customerId}/credentials/${u.id}`, {
                                action: "rename",
                                name: editingUser.name,
                              });
                              setEditingUser(null);
                            })
                          }
                          type="button"
                        >
                          Save
                        </button>
                        <button className="portal-btn small" onClick={() => setEditingUser(null)} type="button">Cancel</button>
                      </span>
                    ) : (
                      <span className="portal-row-actions">
                        {u.name}
                        <button className="portal-link small" onClick={() => setEditingUser({ id: u.id, name: u.name })} type="button">Rename</button>
                      </span>
                    )}
                  </td>
                  <td>{u.lastLoginAt ? fmtDate(u.lastLoginAt) : "Never"}</td>
                  <td className="r">
                    {u.access === "granted" ? (
                      <button
                        className="portal-btn small danger"
                        disabled={busy}
                        onClick={() => void run(async () => {
                          await api("DELETE", `/api/portal/customers/${customerId}/credentials/${u.id}`);
                        })}
                        type="button"
                      >
                        Revoke access
                      </button>
                    ) : confirming === u.id ? (
                      <span className="portal-row-actions">
                        <button
                          className="portal-btn small danger"
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              await api("DELETE", `/api/portal/customers/${customerId}/credentials/${u.id}`);
                              setConfirming(null);
                            })
                          }
                          type="button"
                        >
                          Remove
                        </button>
                        <button className="portal-btn small" onClick={() => setConfirming(null)} type="button">Keep</button>
                      </span>
                    ) : (
                      <span className="portal-row-actions">
                        <button
                          className="portal-btn small"
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              const res = await api<{ email: string; password: string }>(
                                "PATCH",
                                `/api/portal/customers/${customerId}/credentials/${u.id}`,
                                { action: "reset" },
                              );
                              setSecret(res);
                            })
                          }
                          type="button"
                        >
                          Reset password
                        </button>
                        <button className="portal-btn small danger" onClick={() => setConfirming(u.id)} type="button">Remove</button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : loaded ? (
        <p className="portal-muted small portal-login-add-hint">No portal logins yet for this customer.</p>
      ) : null}
    </section>
  );
}

type CustomerTaxExemption = {
  id: number;
  state: string;
  certificateType: string;
  certificateNumber: string;
  validFrom: string | null;
  validTo: string | null;
  documentUrl: string;
  documentName: string;
  verifiedBy: string | null;
  verifiedAt: string | null;
  createdBy: string;
  createdAt: string;
};

const EXEMPTION_STATES = [
  { code: "FL", name: "Florida" },
  { code: "NY", name: "New York" },
];

/** This customer's sales tax exemption claims -- uploading a certificate here never reduces tax by itself; a staff member still has to mark it verified. */
function ExemptionSection({ customerId }: { customerId: number }) {
  const [loaded, setLoaded] = useState(false);
  const [exemptions, setExemptions] = useState<CustomerTaxExemption[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [form, setForm] = useState({ state: "FL", certificateType: "", certificateNumber: "", validFrom: "", validTo: "" });
  const [file, setFile] = useState<File | null>(null);

  const reload = async () => {
    const res = await api<{ exemptions: CustomerTaxExemption[] }>(
      "GET",
      `/api/portal/customers/${customerId}/tax-exemptions`,
    );
    setExemptions(res.exemptions);
    setLoaded(true);
  };

  useEffect(() => {
    void reload();
    // Only on mount: later refreshes are triggered by this section's own actions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId]);

  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await task();
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submitForm(formData: FormData, endpoint: string, method: string) {
    const response = await fetch(endpoint, { method, body: formData });
    const data = (await response.json().catch(() => ({ ok: false }))) as { ok: boolean; error?: string };
    if (!data.ok) throw new Error(data.error || "That change couldn't be saved. Try again.");
  }

  function addExemption(e: React.FormEvent) {
    e.preventDefault();
    void run(async () => {
      const formData = new FormData();
      formData.append("state", form.state);
      formData.append("certificateType", form.certificateType);
      formData.append("certificateNumber", form.certificateNumber);
      formData.append("validFrom", form.validFrom);
      formData.append("validTo", form.validTo);
      if (file) formData.append("file", file);
      await submitForm(formData, `/api/portal/customers/${customerId}/tax-exemptions`, "POST");
      setForm({ state: "FL", certificateType: "", certificateNumber: "", validFrom: "", validTo: "" });
      setFile(null);
    });
  }

  function setVerified(id: number, verified: boolean) {
    void run(async () => {
      const formData = new FormData();
      formData.append("action", verified ? "verify" : "unverify");
      await submitForm(formData, `/api/portal/customers/${customerId}/tax-exemptions/${id}`, "PATCH");
    });
  }

  function removeExemption(id: number) {
    void run(async () => {
      await api("DELETE", `/api/portal/customers/${customerId}/tax-exemptions/${id}`);
      setConfirming(null);
    });
  }

  return (
    <section className="portal-panel">
      <div className="portal-panel-head"><h2>Sales Tax Exemptions</h2></div>
      <p className="portal-hint">
        Log a claimed exemption and attach the certificate if the customer sent one. Uploading a certificate alone
        doesn&apos;t exempt anything -- it still needs to be marked verified below before it affects tax.
      </p>

      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}

      <form className="portal-login-add" onSubmit={addExemption}>
        <label className="portal-field">
          State
          <select onChange={(e) => setForm({ ...form, state: e.target.value })} value={form.state}>
            {EXEMPTION_STATES.map((s) => (
              <option key={s.code} value={s.code}>{s.name}</option>
            ))}
          </select>
        </label>
        <label className="portal-field">
          Certificate type
          <input
            onChange={(e) => setForm({ ...form, certificateType: e.target.value })}
            placeholder="e.g. Resale, Exempt org"
            value={form.certificateType}
          />
        </label>
        <label className="portal-field">
          Certificate number
          <input onChange={(e) => setForm({ ...form, certificateNumber: e.target.value })} value={form.certificateNumber} />
        </label>
        <label className="portal-field">
          Valid from
          <input onChange={(e) => setForm({ ...form, validFrom: e.target.value })} type="date" value={form.validFrom} />
        </label>
        <label className="portal-field">
          Valid to
          <input onChange={(e) => setForm({ ...form, validTo: e.target.value })} type="date" value={form.validTo} />
        </label>
        <label className="portal-field">
          Certificate file
          <input
            accept="image/jpeg,image/png,image/webp,application/pdf"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            type="file"
          />
        </label>
        <button className="portal-btn primary" disabled={busy} type="submit">Add exemption</button>
      </form>

      {exemptions.length ? (
        <div className="portal-table-wrap">
          <table className="portal-table compact">
            <thead>
              <tr>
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
              {exemptions.map((ex) => (
                <tr key={ex.id}>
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
                  <td>
                    {ex.verifiedBy ? (
                      <span className="portal-pill ok">Verified by {ex.verifiedBy}</span>
                    ) : (
                      <span className="portal-pill low">Needs review</span>
                    )}
                  </td>
                  <td className="r">
                    {confirming === ex.id ? (
                      <span className="portal-row-actions">
                        <button className="portal-btn small danger" disabled={busy} onClick={() => removeExemption(ex.id)} type="button">
                          Remove
                        </button>
                        <button className="portal-btn small" onClick={() => setConfirming(null)} type="button">Keep</button>
                      </span>
                    ) : (
                      <span className="portal-row-actions">
                        {ex.verifiedBy ? (
                          <button className="portal-btn small" disabled={busy} onClick={() => setVerified(ex.id, false)} type="button">
                            Un-verify
                          </button>
                        ) : (
                          <button className="portal-btn small primary" disabled={busy} onClick={() => setVerified(ex.id, true)} type="button">
                            Mark verified
                          </button>
                        )}
                        <button className="portal-btn small danger" onClick={() => setConfirming(ex.id)} type="button">Remove</button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : loaded ? (
        <p className="portal-muted small portal-login-add-hint">No exemption claims on file for this customer.</p>
      ) : null}
    </section>
  );
}

/** A freeform scratchpad for this customer -- staff's running notes, saved on demand. */
function NotesSection({ customerId, initialNotes }: { customerId: number; initialNotes: string }) {
  const [notes, setNotes] = useState(initialNotes);
  const [saved, setSaved] = useState(initialNotes);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [justSaved, setJustSaved] = useState(false);
  const dirty = notes !== saved;

  async function save() {
    if (busy || !dirty) return;
    setBusy(true);
    setError("");
    try {
      await api("PATCH", `/api/portal/customers/${customerId}/notes`, { notes });
      setSaved(notes);
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save that note. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="portal-panel">
      <div className="portal-panel-head"><h2>Notes</h2></div>
      <div className="portal-panel-body">
        <label className="portal-field portal-sr" htmlFor="customer-notes">Notes</label>
        <textarea
          className="portal-notes-box"
          id="customer-notes"
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Anything worth remembering about this customer -- preferences, history, reminders…"
          rows={12}
          value={notes}
        />
        {error ? <p className="portal-msg err" role="alert">{error}</p> : null}
        <span className="portal-row-actions">
          <button className="portal-btn primary" disabled={busy || !dirty} onClick={() => void save()} type="button">
            {busy ? "Saving…" : "Save notes"}
          </button>
          {justSaved ? <span className="portal-msg ok">Saved</span> : null}
        </span>
      </div>
    </section>
  );
}

export function CustomerDetailApp({
  customer,
  initialJobs,
  initialCustomers,
  initialTasks,
  salesReps,
  staffUsers,
  currentUserName,
  loadError,
  enabledProviders,
}: {
  customer: Customer;
  initialJobs: Job[];
  initialCustomers: Customer[];
  initialTasks: Task[];
  salesReps: SalesRep[];
  staffUsers: StaffOption[];
  currentUserName: string;
  loadError: string;
  enabledProviders: JobPaymentProvider[];
}) {
  const router = useRouter();
  const [jobs, setJobs] = useState(initialJobs);
  const [customers, setCustomers] = useState(initialCustomers);
  const [tasks, setTasks] = useState(initialTasks);
  const [error, setError] = useState(loadError);
  const [editing, setEditing] = useState(false);
  const [editingJobId, setEditingJobId] = useState<number | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [createdFrom, setCreatedFrom] = useState("");
  const [createdTo, setCreatedTo] = useState("");

  const reloadJobs = async () => {
    try {
      const res = await api<{ jobs: Job[] }>("GET", "/api/portal/jobs");
      setJobs(res.jobs.filter((j) => j.customerId === customer.id));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "This customer's jobs couldn't be refreshed.");
    }
  };

  const reloadTasks = async () => {
    const res = await api<{ tasks: Task[] }>("GET", "/api/portal/tasks");
    setTasks(res.tasks);
  };

  const reloadCustomers = async () => {
    const res = await api<{ customers: Customer[] }>("GET", "/api/portal/customers");
    setCustomers(res.customers);
    return res.customers;
  };

  const suggestions = useMemo(
    () => ({
      decorationTypes: [...new Set(jobs.map((j) => j.decorationType).filter(Boolean))],
      productionFacilities: [...new Set(jobs.map((j) => j.productionFacility).filter(Boolean))],
    }),
    [jobs],
  );

  const repName = salesReps.find((r) => r.id === customer.salesRepId)?.name || "Unassigned";
  const otherAddresses = customer.shippingAddresses.filter((a) => !a.isPrimary);
  const activeJobs = jobs.filter((j) => j.status !== "delivered").length;
  const parentCustomer = customer.parentCustomerId != null ? customers.find((c) => c.id === customer.parentCustomerId) || null : null;
  const subAccounts = customers.filter((c) => c.parentCustomerId === customer.id);
  const editingJob = editingJobId ? jobs.find((j) => j.id === editingJobId) || null : null;

  const filteredJobs = useMemo(
    () =>
      jobs.filter((j) => {
        if (statusFilter && j.status !== statusFilter) return false;
        const createdDate = j.createdAt.slice(0, 10);
        if (createdFrom && createdDate < createdFrom) return false;
        if (createdTo && createdDate > createdTo) return false;
        return true;
      }),
    [jobs, statusFilter, createdFrom, createdTo],
  );

  async function handleDelete() {
    setDeleting(true);
    setDeleteError("");
    try {
      await api("DELETE", `/api/portal/customers/${customer.id}`);
      router.push("/portal/customers");
    } catch (err) {
      setDeleting(false);
      setDeleteError(err instanceof Error ? err.message : "Couldn't delete this customer.");
    }
  }

  return (
    <div className="portal-crm">
      <Link className="portal-link" href="/portal/customers">← All customers</Link>

      <div className="portal-title-row">
        <div>
          <span className="portal-eyebrow">{customer.kind === "company" ? "Company" : "Individual"}</span>
          <h1>{customerTitle(customer)}</h1>
          {parentCustomer ? (
            <p className="portal-muted small">
              Part of <Link className="portal-link" href={`/portal/customers/${parentCustomer.id}`}>{customerTitle(parentCustomer)}</Link>
            </p>
          ) : null}
        </div>
        <span className="portal-row-actions">
          {confirmingDelete ? (
            <>
              <span className="portal-muted small">Delete this customer?</span>
              <button className="portal-btn small danger" disabled={deleting} onClick={() => void handleDelete()} type="button">
                Delete
              </button>
              <button className="portal-btn small" onClick={() => setConfirmingDelete(false)} type="button">Cancel</button>
            </>
          ) : (
            <button className="portal-btn danger" onClick={() => setConfirmingDelete(true)} type="button">Delete</button>
          )}
          <button className="portal-btn primary" onClick={() => setEditing(true)} type="button">Edit</button>
        </span>
      </div>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}
      {deleteError ? <p className="portal-msg err" role="alert">{deleteError}</p> : null}

      <section aria-label="Summary" className="portal-summary">
        <div><span className="portal-eyebrow">Total jobs</span><strong>{count.format(jobs.length)}</strong></div>
        <div><span className="portal-eyebrow">Active jobs</span><strong>{count.format(activeJobs)}</strong></div>
        <div><span className="portal-eyebrow">Sales rep</span><strong>{repName}</strong></div>
        <div><span className="portal-eyebrow">Subscribed</span><strong>{customer.subscribed ? "Yes" : "No"}</strong></div>
      </section>

      <div className="portal-detail-grid">
        <section className="portal-panel portal-panel-compact">
          <div className="portal-panel-head"><h2>Contact</h2></div>
          <div className="portal-panel-body">
            {customer.kind === "company" ? <Field label="Point of contact" value={customer.pointOfContact} /> : null}
            <Field label="Phone" value={customer.phone} />
            <Field label="Email" value={customer.emails.length ? customer.emails.join(", ") : ""} />
            <Field label="Inventory held" value={customer.inventoryHeld ? "Yes" : "No"} />
            <Field label="Terms" value={PAYMENT_TERMS_LABEL[customer.paymentTerms]} />
          </div>
        </section>

        <section className="portal-panel portal-panel-compact">
          <div className="portal-panel-head"><h2>Addresses</h2></div>
          <div className="portal-panel-body">
            <Field label="Billing" value={addressSummary(customer.billingAddress)} />
            <Field label="Primary shipping" value={addressSummary(customer.shippingAddress)} />
            {otherAddresses.length ? (
              <div className="portal-copy">
                <span className="portal-eyebrow">Other shipping addresses</span>
                <ul className="portal-address-list">
                  {otherAddresses.map((a) => (
                    <li key={a.id}><span className="portal-address-summary">{addressSummary(a)}</span></li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </section>

        <section className="portal-panel portal-panel-compact">
          <div className="portal-panel-head"><h2>Sub-accounts</h2></div>
          <div className="portal-panel-body">
            {subAccounts.length ? (
              <ul className="portal-address-list">
                {subAccounts.map((s) => (
                  <li key={s.id}>
                    <Link className="portal-link" href={`/portal/customers/${s.id}`}>{customerTitle(s)}</Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="portal-muted small">No sub-accounts yet. Set this as the parent organization on another customer to group it here.</p>
            )}
          </div>
        </section>
      </div>

      <CredentialsSection customerId={customer.id} />
      <ExemptionSection customerId={customer.id} />

      <section className="portal-panel">
        <div className="portal-panel-head"><h2>Jobs</h2></div>
        <div className="portal-toolbar">
          <select aria-label="Filter by status" onChange={(e) => setStatusFilter(e.target.value)} value={statusFilter}>
            <option value="">All statuses</option>
            {Object.entries(JOB_STATUS_LABEL).map(([key, label]) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </select>
          <label className="portal-toolbar-date">
            Created after
            <input aria-label="Created after" onChange={(e) => setCreatedFrom(e.target.value)} type="date" value={createdFrom} />
          </label>
          <label className="portal-toolbar-date">
            Created before
            <input aria-label="Created before" onChange={(e) => setCreatedTo(e.target.value)} type="date" value={createdTo} />
          </label>
          {statusFilter || createdFrom || createdTo ? (
            <button
              className="portal-btn small"
              onClick={() => {
                setStatusFilter("");
                setCreatedFrom("");
                setCreatedTo("");
              }}
              type="button"
            >
              Clear filters
            </button>
          ) : null}
        </div>
        <div className="portal-table-wrap">
          <table className="portal-table">
            <thead>
              <tr>
                <th>Job name</th>
                <th>Stage</th>
                <th>In-hand date</th>
                <th>Decoration</th>
                <th className="r">Quantity</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {filteredJobs.length ? (
                filteredJobs.map((j) => (
                  <tr key={j.id}>
                    <td>
                      <button className="portal-link" onClick={() => setEditingJobId(j.id)} type="button">
                        {j.jobName || "Untitled job"}
                      </button>
                    </td>
                    <td>{JOB_STATUS_LABEL[j.status]}</td>
                    <td>{j.inHandDate ? fmtInHandDate(j.inHandDate) : ""}</td>
                    <td>{j.decorationType}</td>
                    <td className="r">{j.quantity ? count.format(j.quantity) : ""}</td>
                    <td>{fmtDate(j.createdAt)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td className="portal-col-empty" colSpan={6}>
                    {jobs.length ? "No jobs match those filters." : "No jobs yet for this customer."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <NotesSection customerId={customer.id} initialNotes={customer.notes} />

      {editing ? (
        <CustomerModal
          close={() => setEditing(false)}
          customer={customer}
          customers={customers}
          onSaved={async () => {
            router.refresh();
          }}
          salesReps={salesReps}
        />
      ) : null}

      {editingJob ? (
        <JobModal
          close={() => setEditingJobId(null)}
          currentUserName={currentUserName}
          customers={customers}
          enabledProviders={enabledProviders}
          job={editingJob}
          onSaved={reloadJobs}
          reloadCustomers={reloadCustomers}
          reloadTasks={reloadTasks}
          salesReps={salesReps}
          staffUsers={staffUsers}
          suggestions={suggestions}
          tasks={tasks}
        />
      ) : null}
    </div>
  );
}
