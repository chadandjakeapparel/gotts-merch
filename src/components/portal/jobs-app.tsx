"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { CARRIERS, carrierTrackingUrl, detectCarrier } from "@/lib/portal/shipping";
import { TAX_CATEGORIES } from "@/lib/portal/tax-categories";
import type { Address, CatalogItem, Customer, Job, JobActivity, JobPayment, JobPaymentOverride, JobPaymentProvider, JobStatus, SalesRep, Task } from "@/lib/portal/types";
import { CopyField } from "./admin-app";
import { api } from "./api";
import { ItemNameField } from "./crm-app";
import { CustomerModal, customerTitle } from "./customers-app";
import { isImageFile } from "./image-lightbox";
import { type StaffOption, TasksSection } from "./tasks-app";

const count = new Intl.NumberFormat("en-US");
const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const currencyWhole = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/** Same shape as jobTotals() in lib/portal/jobs.ts, recomputed here so this client component doesn't pull in server-only db code. */
function jobTotal(job: Job): number {
  const subtotal = job.lineItems.reduce((sum, li) => sum + li.quantity * li.unitPrice, 0);
  const taxableSubtotal = job.lineItems.filter((li) => li.taxable).reduce((sum, li) => sum + li.quantity * li.unitPrice, 0);
  const tax = job.taxOverrideAmount != null ? job.taxOverrideAmount : Math.round(taxableSubtotal * (job.taxRate / 100) * 100) / 100;
  return subtotal + tax;
}

/** Same fallback the Finance ledger uses (invoices.ts) when a job has no invoice number of its own, so the two areas always show the same label for a job. */
function invoiceLabel(job: Job): string {
  return job.invoiceNumber || `INV-${String(job.id).padStart(5, "0")}`;
}

/** Same as jobAmountPaid() in lib/portal/jobs.ts. */
function jobAmountPaid(job: Pick<Job, "payments">): number {
  return job.payments.filter((p) => p.status === "paid").reduce((sum, p) => sum + p.amount, 0);
}

type JobPaymentState = "paid" | "partial" | "not_paid";

/** Same shape as jobPaymentState() in lib/portal/jobs.ts, recomputed here so this client component doesn't pull in server-only db code. */
function jobPaymentState(job: Job): JobPaymentState {
  if (job.paymentOverride === "paid") return "paid";
  if (job.paymentOverride === "not_paid") return "not_paid";
  const collected = jobAmountPaid(job);
  if (collected <= 0.005) return "not_paid";
  const total = jobTotal(job);
  if (total <= 0 || collected >= total - 0.005) return "paid";
  return "partial";
}

/** Same as jobBalanceDue() in lib/portal/jobs.ts. */
function jobBalanceDue(job: Job): number {
  const total = jobTotal(job);
  return Math.max(0, Math.round((total - jobAmountPaid(job)) * 100) / 100);
}

function emptyJobLine() {
  return { itemName: "", description: "", color: "", size: "", quantity: "1", unitPrice: "", taxable: true, taxCategory: "" };
}

const STAGES: { key: JobStatus; label: string }[] = [
  { key: "pending", label: "Pending" },
  { key: "in_production", label: "In Production" },
  { key: "ready", label: "Ready to Ship/Pickup" },
  { key: "delivered", label: "Delivered" },
];

const JOB_ACTIVITY_LABEL: Record<JobActivity["kind"], string> = {
  note: "Note",
  status: "Status",
  change: "Change",
};

/** A validated categorical palette (fixed hue order, CVD-safe adjacent pairs) for color-coding the Calendar view by production facility. */
const FACILITY_PALETTE: { bg: string; fg: string }[] = [
  { bg: "#257de0", fg: "#ffffff" },
  { bg: "#f47230", fg: "#ffffff" },
  { bg: "#00b894", fg: "#ffffff" },
  { bg: "#f2a600", fg: "#0b0b0b" },
  { bg: "#ee7fac", fg: "#ffffff" },
  { bg: "#008a17", fg: "#ffffff" },
  { bg: "#6a4ce2", fg: "#ffffff" },
  { bg: "#ec4647", fg: "#ffffff" },
];
const FACILITY_FALLBACK = { bg: "#9c9c9c", fg: "#ffffff" };

/** A facility's color, by its fixed position in an alphabetically-sorted facility list -- stable across reloads as long as the set of facilities doesn't change. Past the palette's 8 slots, or with no facility set, falls back to a neutral gray rather than inventing a 9th hue. */
function facilityColor(facility: string, orderedFacilities: string[]): { bg: string; fg: string } {
  if (!facility) return FACILITY_FALLBACK;
  const idx = orderedFacilities.indexOf(facility);
  return idx >= 0 && idx < FACILITY_PALETTE.length ? FACILITY_PALETTE[idx] : FACILITY_FALLBACK;
}

/** The 42 "YYYY-MM-DD" dates (6 full weeks, Sunday-start) that cover a month's Google-Calendar-style grid, including the leading/trailing days of adjacent months. */
function monthGrid(cursor: Date): string[] {
  const start = new Date(cursor.getFullYear(), cursor.getMonth(), 1 - cursor.getDay());
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
}

/** Parses a "YYYY-MM-DD" date as a local date, so it never shifts a day off in formatting. */
function fmtInHandDate(value: string) {
  if (!value) return "";
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return value;
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function fmtLogDate(value: string) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function fmtCreatedDate(value: string) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

const PAYMENT_STATUS_LABEL: Record<JobPayment["status"], string> = {
  pending: "Awaiting payment",
  paid: "Paid",
  expired: "Expired",
  canceled: "Canceled",
};

const PAYMENT_STATUS_PILL: Record<JobPayment["status"], string> = {
  pending: "low",
  paid: "ok",
  expired: "out",
  canceled: "out",
};

export function fmtFileSize(bytes: number) {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Images open directly; anything else forces a download instead of letting the browser render it live (a stored content-type isn't fully trustworthy). */
export function fileHref(f: { url: string; contentType: string }) {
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

function ModalFrame({
  title,
  children,
  footer,
  close,
  wide,
}: {
  title: string;
  children: React.ReactNode;
  footer: React.ReactNode;
  close: () => void;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);
  return (
    <div className="portal-scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div aria-modal="true" className={`portal-modal${wide ? " portal-modal-xwide" : ""}`} role="dialog">
        <div className="portal-modal-head"><h2>{title}</h2></div>
        <div className="portal-modal-body">{children}</div>
        <div className="portal-modal-foot">{footer}</div>
      </div>
    </div>
  );
}

export function JobsApp({
  initialJobs,
  initialCustomers,
  initialSalesReps,
  initialTasks,
  staffUsers,
  currentUserName,
  loadError,
  enabledProviders,
}: {
  initialJobs: Job[];
  initialCustomers: Customer[];
  initialSalesReps: SalesRep[];
  initialTasks: Task[];
  staffUsers: StaffOption[];
  currentUserName: string;
  loadError: string;
  enabledProviders: JobPaymentProvider[];
}) {
  const searchParams = useSearchParams();
  const [jobs, setJobs] = useState(initialJobs);
  const [customers, setCustomers] = useState(initialCustomers);
  const [tasks, setTasks] = useState(initialTasks);
  const salesReps = initialSalesReps;
  const [error, setError] = useState(loadError);
  // Opens straight to a job when linked in as /portal/jobs?job=<id>, e.g. from the CRM after a lead is converted.
  const [selectedId, setSelectedId] = useState<number | null>(() => {
    const jobParam = Number(searchParams.get("job"));
    return jobParam > 0 ? jobParam : null;
  });
  const [adding, setAdding] = useState(false);
  const [view, setView] = useState<"board" | "calendar">("board");
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [dragOverStage, setDragOverStage] = useState<JobStatus | null>(null);
  const [query, setQuery] = useState("");
  const [customerFilter, setCustomerFilter] = useState("");
  const [jobTypeFilter, setJobTypeFilter] = useState("");
  const [facilityFilter, setFacilityFilter] = useState("");
  const [createdFrom, setCreatedFrom] = useState("");
  const [createdTo, setCreatedTo] = useState("");

  const reload = async () => {
    try {
      const res = await api<{ jobs: Job[] }>("GET", "/api/portal/jobs");
      setJobs(res.jobs);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "The job board couldn't be refreshed.");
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

  /** Moves a job to a stage by drag and drop, updating right away and reverting if the save fails. */
  async function moveJob(jobId: number, status: JobStatus) {
    const previous = jobs;
    const job = previous.find((j) => j.id === jobId);
    if (!job || job.status === status) return;
    setJobs((current) => current.map((j) => (j.id === jobId ? { ...j, status } : j)));
    try {
      await api("PATCH", `/api/portal/jobs/${jobId}/status`, { status });
    } catch (err) {
      setJobs(previous);
      setError(err instanceof Error ? err.message : "Couldn't move that job. Try again.");
    }
  }

  /** Schedules (or reschedules, or unschedules) a job's production date -- the Calendar view's click-to-schedule and drag-to-reschedule, same optimistic-update-then-revert shape as moveJob. */
  async function setProductionDate(jobId: number, productionDate: string) {
    const previous = jobs;
    const job = previous.find((j) => j.id === jobId);
    if (!job || job.productionDate === productionDate) return;
    setJobs((current) => current.map((j) => (j.id === jobId ? { ...j, productionDate } : j)));
    try {
      await api("PATCH", `/api/portal/jobs/${jobId}/production-date`, { productionDate });
    } catch (err) {
      setJobs(previous);
      setError(err instanceof Error ? err.message : "Couldn't schedule that job. Try again.");
    }
  }

  const customerName = useMemo(() => {
    const m = new Map(customers.map((c) => [c.id, customerTitle(c)]));
    return (id: number | null) => (id == null ? "" : m.get(id) || "Unknown customer");
  }, [customers]);

  const suggestions = useMemo(
    () => ({
      decorationTypes: [...new Set(jobs.map((j) => j.decorationType).filter(Boolean))],
      productionFacilities: [...new Set(jobs.map((j) => j.productionFacility).filter(Boolean))],
    }),
    [jobs],
  );

  const customerOptions = useMemo(
    () => customers.map((c) => ({ id: c.id, name: customerTitle(c) })).sort((a, b) => a.name.localeCompare(b.name)),
    [customers],
  );

  const filteredJobs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return jobs.filter((j) => {
      if (customerFilter && String(j.customerId) !== customerFilter) return false;
      if (jobTypeFilter && j.decorationType !== jobTypeFilter) return false;
      if (facilityFilter && j.productionFacility !== facilityFilter) return false;
      const createdDate = j.createdAt.slice(0, 10);
      if (createdFrom && createdDate < createdFrom) return false;
      if (createdTo && createdDate > createdTo) return false;
      if (!q) return true;
      const haystack = [
        j.jobName,
        customerName(j.customerId),
        j.contactName,
        j.poNumbers,
        j.decorationType,
        j.productionFacility,
        j.inHandDate ? fmtInHandDate(j.inHandDate) : "",
        j.goodsOrdered ? "goods ordered" : "goods not ordered",
        String(j.quantity),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [jobs, query, customerFilter, jobTypeFilter, facilityFilter, createdFrom, createdTo, customerName]);

  const byStage = useMemo(() => {
    const m = new Map<JobStatus, Job[]>(STAGES.map((s) => [s.key, [] as Job[]]));
    for (const j of filteredJobs) m.get(j.status)?.push(j);
    return m;
  }, [filteredJobs]);

  const totals = useMemo(() => {
    const active = jobs.filter((j) => j.status !== "delivered");
    return {
      active: active.length,
      awaitingGoods: active.filter((j) => !j.goodsOrdered).length,
      ready: jobs.filter((j) => j.status === "ready").length,
      delivered: jobs.filter((j) => j.status === "delivered").length,
    };
  }, [jobs]);

  const selected = selectedId ? jobs.find((j) => j.id === selectedId) || null : null;

  return (
    <div className="portal-crm">
      <div className="portal-title-row">
        <div>
          <span className="portal-eyebrow">Internal</span>
          <h1>Job Board</h1>
        </div>
        <span className="portal-row-actions">
          <button className={`portal-btn ${view === "board" ? "primary" : ""}`} onClick={() => setView("board")} type="button">
            Board
          </button>
          <button className={`portal-btn ${view === "calendar" ? "primary" : ""}`} onClick={() => setView("calendar")} type="button">
            Calendar
          </button>
          <button className="portal-btn primary" onClick={() => setAdding(true)} type="button">New job</button>
        </span>
      </div>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}

      <section aria-label="Totals" className="portal-summary">
        <div><span className="portal-eyebrow">Active jobs</span><strong>{count.format(totals.active)}</strong></div>
        <div><span className="portal-eyebrow">Awaiting goods</span><strong>{count.format(totals.awaitingGoods)}</strong></div>
        <div><span className="portal-eyebrow">Ready to ship/pickup</span><strong>{count.format(totals.ready)}</strong></div>
        <div><span className="portal-eyebrow">Delivered</span><strong>{count.format(totals.delivered)}</strong></div>
      </section>

      <div className="portal-toolbar">
        <input
          aria-label="Search jobs"
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search job name, customer, contact, PO #, decoration, facility…"
          type="search"
          value={query}
        />
        <select aria-label="Filter by customer" onChange={(e) => setCustomerFilter(e.target.value)} value={customerFilter}>
          <option value="">All customers</option>
          {customerOptions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select aria-label="Filter by job type" onChange={(e) => setJobTypeFilter(e.target.value)} value={jobTypeFilter}>
          <option value="">All job types</option>
          {suggestions.decorationTypes.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <select
          aria-label="Filter by production facility"
          onChange={(e) => setFacilityFilter(e.target.value)}
          value={facilityFilter}
        >
          <option value="">All production facilities</option>
          {suggestions.productionFacilities.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
        <label className="portal-toolbar-date">
          Created after
          <input aria-label="Created after" onChange={(e) => setCreatedFrom(e.target.value)} type="date" value={createdFrom} />
        </label>
        <label className="portal-toolbar-date">
          Created before
          <input aria-label="Created before" onChange={(e) => setCreatedTo(e.target.value)} type="date" value={createdTo} />
        </label>
        {createdFrom || createdTo ? (
          <button
            className="portal-btn small"
            onClick={() => {
              setCreatedFrom("");
              setCreatedTo("");
            }}
            type="button"
          >
            Clear dates
          </button>
        ) : null}
      </div>

      {view === "calendar" ? (
        <JobCalendar
          customerName={customerName}
          jobs={filteredJobs}
          onSchedule={(jobId, date) => void setProductionDate(jobId, date)}
          onSelectJob={setSelectedId}
          suggestions={suggestions}
        />
      ) : (
      <div className="portal-board">
        {STAGES.map((s) => {
          const items = byStage.get(s.key) || [];
          return (
            <div className={`portal-col ${s.key}`} key={s.key}>
              <div className="portal-col-head">
                <h3>{s.label}</h3>
                <span className="portal-count">{items.length}</span>
              </div>
              <div
                className={`portal-cards${dragOverStage === s.key ? " drag-over" : ""}`}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    setDragOverStage((current) => (current === s.key ? null : current));
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  if (dragOverStage !== s.key) setDragOverStage(s.key);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverStage(null);
                  const id = Number(e.dataTransfer.getData("text/plain"));
                  if (id) void moveJob(id, s.key);
                }}
              >
                {items.length ? (
                  items.map((j) => {
                    const paymentState = jobPaymentState(j);
                    return (
                    <div
                      className={`portal-card${draggingId === j.id ? " dragging" : ""}`}
                      draggable
                      key={j.id}
                      onClick={() => setSelectedId(j.id)}
                      onDragEnd={() => setDraggingId(null)}
                      onDragStart={(e) => {
                        setDraggingId(j.id);
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", String(j.id));
                      }}
                      onKeyDown={(e) => {
                        // Enter/Space on the artwork buttons inside must not also open the job.
                        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                          e.preventDefault();
                          setSelectedId(j.id);
                        }
                      }}
                      role="button"
                      tabIndex={0}
                    >
                      <div className="portal-card-head">
                        <h4>{customerName(j.customerId) || "Unassigned customer"}</h4>
                        <span className="portal-card-total">{currencyWhole.format(Math.ceil(jobTotal(j)))}</span>
                      </div>
                      <p className="portal-card-jobname">
                        {j.jobName || "Untitled job"}
                        {j.salesOrderNumber ? <span className="portal-muted small"> · {j.salesOrderNumber}</span> : null}
                        {j.customerId && j.lineItems.length && jobTotal(j) > 0 ? (
                          <span className="portal-muted small"> · Inv {invoiceLabel(j)}</span>
                        ) : null}
                      </p>
                      <div className="portal-card-meta">
                        <span className="portal-muted">
                          {j.inHandDate ? fmtInHandDate(j.inHandDate) : "No in-hand date"}
                          {j.productionDate ? ` · Production ${fmtInHandDate(j.productionDate)}` : ""}
                        </span>
                        <span className="portal-row-actions">
                          <span className={`portal-pill ${j.goodsOrdered ? "ok" : "warn"}`}>
                            Goods {j.goodsOrdered ? "ordered" : "not ordered"}
                          </span>
                          <span
                            className={`portal-pill ${paymentState === "paid" ? "ok" : paymentState === "partial" ? "warn" : "out"}`}
                          >
                            {paymentState === "paid" ? "Paid" : paymentState === "partial" ? "Partial" : "Not Paid"}
                          </span>
                        </span>
                      </div>
                      <div className="portal-card-foot">
                        <span className="portal-muted">{j.decorationType || "No decoration set"}</span>
                        {j.quantity ? <span>{count.format(j.quantity)} pcs</span> : null}
                      </div>
                      <div className="portal-card-foot">
                        <span className="portal-muted small">Created {fmtCreatedDate(j.createdAt)}</span>
                        <span className="portal-row-actions">
                          {j.estimateId != null ? <span className="portal-pill ok">From estimate</span> : null}
                          {j.files.length ? (
                            <span className="portal-pill">{j.files.length} file{j.files.length === 1 ? "" : "s"}</span>
                          ) : null}
                        </span>
                      </div>
                      <CardArtworkButtons job={j} />
                      <span className="portal-job-tip">
                        <strong>{j.jobName || "Untitled job"}</strong>
                        <span>{j.inHandDate ? `In hand ${fmtInHandDate(j.inHandDate)}` : "No in-hand date set"}</span>
                        {j.productionDate ? <span>Production {fmtInHandDate(j.productionDate)}</span> : null}
                      </span>
                    </div>
                    );
                  })
                ) : (
                  <p className="portal-col-empty">No jobs</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
      )}

      {adding ? (
        <JobModal
          close={() => setAdding(false)}
          currentUserName={currentUserName}
          customers={customers}
          enabledProviders={enabledProviders}
          job={null}
          onSaved={reload}
          reloadCustomers={reloadCustomers}
          reloadTasks={reloadTasks}
          salesReps={salesReps}
          staffUsers={staffUsers}
          suggestions={suggestions}
          tasks={tasks}
        />
      ) : null}
      {selected ? (
        <JobModal
          close={() => setSelectedId(null)}
          currentUserName={currentUserName}
          customers={customers}
          enabledProviders={enabledProviders}
          job={selected}
          key={selected.id}
          onSaved={reload}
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

function CardArtworkButtons({ job }: { job: Job }) {
  if (job.artFolderId == null || !job.artFileCount) {
    return (
      <div className="portal-card-art" title="No artwork has been submitted for this job">
        <button className="portal-btn small" disabled type="button">View artwork</button>
        <button className="portal-btn small" disabled type="button">Download artwork</button>
      </div>
    );
  }
  return (
    <div className="portal-card-art" onClick={(e) => e.stopPropagation()}>
      <Link className="portal-btn small" draggable={false} href={`/portal/files/${job.artFolderId}`}>View artwork</Link>
      <a className="portal-btn small" download draggable={false} href={`/api/portal/jobs/${job.id}/artwork`}>Download artwork</a>
    </div>
  );
}

/**
 * A Google-Calendar-style month grid for scheduling jobs by production
 * date. Each scheduled job shows as a chip colored by its production
 * facility; drag a chip to a different day to reschedule it, or click an
 * empty part of a day to open a picker and schedule one of this (already
 * filtered) list's jobs there.
 */
function JobCalendar({
  jobs,
  customerName,
  onSchedule,
  onSelectJob,
  suggestions,
}: {
  jobs: Job[];
  customerName: (id: number | null) => string;
  onSchedule: (jobId: number, date: string) => void;
  onSelectJob: (id: number) => void;
  suggestions: { decorationTypes: string[]; productionFacilities: string[] };
}) {
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [draggingJobId, setDraggingJobId] = useState<number | null>(null);
  const [dragOverDate, setDragOverDate] = useState<string | null>(null);
  const [schedulingDate, setSchedulingDate] = useState<string | null>(null);

  const orderedFacilities = useMemo(
    () => [...suggestions.productionFacilities].sort((a, b) => a.localeCompare(b)),
    [suggestions.productionFacilities],
  );

  const jobsByDate = useMemo(() => {
    const m = new Map<string, Job[]>();
    for (const j of jobs) {
      if (!j.productionDate) continue;
      m.set(j.productionDate, [...(m.get(j.productionDate) || []), j]);
    }
    return m;
  }, [jobs]);

  const days = useMemo(() => monthGrid(cursor), [cursor]);
  const todayStr = new Date().toISOString().slice(0, 10);
  const monthLabel = cursor.toLocaleDateString("en-US", { month: "long", year: "numeric" });

  return (
    <div className="portal-calendar-wrap">
      <div className="portal-calendar-head">
        <h3>{monthLabel}</h3>
        <span className="portal-row-actions">
          <button className="portal-btn small" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))} type="button">
            ‹ Prev
          </button>
          <button
            className="portal-btn small"
            onClick={() => setCursor(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}
            type="button"
          >
            Today
          </button>
          <button className="portal-btn small" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))} type="button">
            Next ›
          </button>
        </span>
      </div>

      {orderedFacilities.length ? (
        <div className="portal-calendar-legend">
          {orderedFacilities.map((f) => (
            <span className="portal-calendar-legend-item" key={f}>
              <span className="portal-calendar-dot" style={{ background: facilityColor(f, orderedFacilities).bg }} />
              {f}
            </span>
          ))}
        </div>
      ) : null}

      <div className="portal-calendar-grid">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <div className="portal-calendar-dow" key={d}>{d}</div>
        ))}
        {days.map((date) => {
          const inMonth = Number(date.slice(5, 7)) - 1 === cursor.getMonth();
          const dayJobs = jobsByDate.get(date) || [];
          return (
            <div
              className={[
                "portal-calendar-day",
                inMonth ? "" : "outside",
                date === todayStr ? "today" : "",
                dragOverDate === date ? "drag-over" : "",
              ].filter(Boolean).join(" ")}
              key={date}
              onClick={() => setSchedulingDate(date)}
              onDragLeave={() => setDragOverDate((current) => (current === date ? null : current))}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                if (dragOverDate !== date) setDragOverDate(date);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setDragOverDate(null);
                const id = Number(e.dataTransfer.getData("text/plain"));
                if (id) onSchedule(id, date);
              }}
            >
              <span className="portal-calendar-daynum">{Number(date.slice(8, 10))}</span>
              <div className="portal-calendar-chips">
                {dayJobs.map((j) => {
                  const color = facilityColor(j.productionFacility, orderedFacilities);
                  return (
                    <button
                      className={`portal-calendar-chip${draggingJobId === j.id ? " dragging" : ""}`}
                      draggable
                      key={j.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectJob(j.id);
                      }}
                      onDragEnd={() => setDraggingJobId(null)}
                      onDragStart={(e) => {
                        e.stopPropagation();
                        setDraggingJobId(j.id);
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", String(j.id));
                      }}
                      style={{ background: color.bg, color: color.fg }}
                      title={`${j.jobName || "Untitled job"} — ${j.productionFacility || "No facility set"}`}
                      type="button"
                    >
                      {j.jobName || "Untitled job"}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {schedulingDate ? (
        <ScheduleJobModal
          close={() => setSchedulingDate(null)}
          customerName={customerName}
          date={schedulingDate}
          jobs={jobs}
          onSchedule={(jobId) => {
            onSchedule(jobId, schedulingDate);
            setSchedulingDate(null);
          }}
        />
      ) : null}
    </div>
  );
}

/** A search-to-schedule picker: pick a job from this list to set its production date to this day. */
function ScheduleJobModal({
  date,
  jobs,
  customerName,
  close,
  onSchedule,
}: {
  date: string;
  jobs: Job[];
  customerName: (id: number | null) => string;
  close: () => void;
  onSchedule: (jobId: number) => void;
}) {
  const [query, setQuery] = useState("");
  const matches = useMemo(() => {
    const sorted = [...jobs].sort((a, b) => (a.jobName || "").localeCompare(b.jobName || ""));
    const q = query.trim().toLowerCase();
    if (!q) return sorted.slice(0, 50);
    return sorted
      .filter((j) => [j.jobName, j.salesOrderNumber, j.productionFacility, customerName(j.customerId)].join(" ").toLowerCase().includes(q))
      .slice(0, 50);
  }, [jobs, query, customerName]);

  return (
    <ModalFrame
      close={close}
      footer={<button className="portal-btn" onClick={close} type="button">Close</button>}
      title={`Schedule for ${fmtInHandDate(date)}`}
    >
      <input
        aria-label="Search jobs"
        autoFocus
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search job name, customer, SO #, facility…"
        type="search"
        value={query}
      />
      <ul className="portal-schedule-picker-list">
        {matches.length ? (
          matches.map((j) => (
            <li key={j.id}>
              <div>
                <strong>{j.jobName || "Untitled job"}</strong>
                <div className="portal-muted small">
                  {customerName(j.customerId) || "Unassigned customer"}
                  {j.productionFacility ? ` · ${j.productionFacility}` : ""}
                  {j.productionDate ? ` · currently ${fmtInHandDate(j.productionDate)}` : ""}
                </div>
              </div>
              <button className="portal-btn small" onClick={() => onSchedule(j.id)} type="button">
                Schedule here
              </button>
            </li>
          ))
        ) : (
          <li className="portal-col-empty">No jobs match.</li>
        )}
      </ul>
    </ModalFrame>
  );
}

/** A searchable customer picker: type to filter, click a result to choose it. */
function CustomerCombobox({
  customers,
  value,
  onChange,
  onCreateNew,
}: {
  customers: Customer[];
  value: string;
  onChange: (id: string) => void;
  onCreateNew: () => void;
}) {
  const options = useMemo(
    () => customers.map((c) => ({ id: c.id, name: customerTitle(c) })).sort((a, b) => a.name.localeCompare(b.name)),
    [customers],
  );
  const selectedName = options.find((o) => String(o.id) === value)?.name || "";
  const [query, setQuery] = useState(selectedName);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  // Keeps the box's text in sync when the selection changes from outside
  // (picking a result, or finishing "+ Create new customer…").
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
        aria-label="Customer name"
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        placeholder="Search customers…"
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
            <p className="portal-combobox__empty">No customers match &quot;{query}&quot;.</p>
          )}
          <button
            className="portal-combobox__option new"
            onMouseDown={(e) => {
              e.preventDefault();
              setOpen(false);
              onCreateNew();
            }}
            type="button"
          >
            + Create new customer…
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function JobModal({
  job,
  close,
  onSaved,
  customers,
  salesReps,
  reloadCustomers,
  suggestions,
  staffUsers,
  tasks,
  currentUserName,
  reloadTasks,
  enabledProviders,
}: {
  job: Job | null;
  close: () => void;
  onSaved: () => Promise<void>;
  customers: Customer[];
  salesReps: SalesRep[];
  staffUsers: StaffOption[];
  tasks: Task[];
  currentUserName: string;
  reloadTasks: () => Promise<void>;
  reloadCustomers: () => Promise<Customer[]>;
  suggestions: { decorationTypes: string[]; productionFacilities: string[] };
  enabledProviders: JobPaymentProvider[];
}) {
  const [customerId, setCustomerId] = useState(job?.customerId != null ? String(job.customerId) : "");
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [form, setForm] = useState({
    jobName: job?.jobName || "",
    contactName: job?.contactName || "",
    inHandDate: job?.inHandDate || "",
    poNumbers: job?.poNumbers || "",
    decorationType: job?.decorationType || "",
    quantity: String(job?.quantity ?? 0),
    productionFacility: job?.productionFacility || "",
    productionDate: job?.productionDate || "",
    salesOrderNumber: job?.salesOrderNumber || "",
    invoiceNumber: job?.invoiceNumber || "",
    notes: job?.notes || "",
  });
  const [goodsOrdered, setGoodsOrdered] = useState(job?.goodsOrdered || false);
  const [status, setStatus] = useState<JobStatus>(job?.status || "pending");
  const [lines, setLines] = useState(
    job?.lineItems.length
      ? job.lineItems.map((li) => ({
          itemName: li.itemName,
          description: li.description,
          color: li.color,
          size: li.size,
          quantity: String(li.quantity),
          unitPrice: String(li.unitPrice),
          taxable: li.taxable,
          taxCategory: li.taxCategory,
        }))
      : [emptyJobLine()],
  );
  const [taxRate, setTaxRate] = useState(String(job?.taxRate ?? 0));
  const blankShipTo: Address = { name: "", line1: "", line2: "", city: "", state: "", zip: "", country: "US" };
  const [shipTo, setShipTo] = useState<Address>(
    job && (job.shipToAddress.line1 || job.shipToAddress.city || job.shipToAddress.state || job.shipToAddress.zip)
      ? job.shipToAddress
      : blankShipTo,
  );
  const lastShipZipLookup = useRef("");
  const [shipZipStatus, setShipZipStatus] = useState<"idle" | "looking" | "miss">("idle");
  const selectedCustomer = customers.find((c) => String(c.id) === customerId) || null;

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
  const [tab, setTab] = useState<"items" | "shipping" | "payments" | "shipment">("items");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const { busy, error, setError, submit } = useSubmit(async () => {
    await onSaved();
    close();
  });
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });

  const lineAmount = (l: (typeof lines)[number]) => (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0);
  const subtotal = lines.reduce((sum, l) => sum + lineAmount(l), 0);
  const taxableSubtotal = lines.filter((l) => l.taxable).reduce((sum, l) => sum + lineAmount(l), 0);
  const manualTaxAmount = taxableSubtotal * ((Number(taxRate) || 0) / 100);
  // When the sales tax engine's own calculation is what's actually charged (a live FL/NY ship-to),
  // show that instead of the manual-rate preview -- it won't reflect unsaved line/ship-to edits
  // until the next save recalculates it.
  const taxAmount = job?.taxOverrideAmount ?? manualTaxAmount;
  const total = subtotal + taxAmount;

  async function handleCustomerCreated() {
    const before = new Set(customers.map((c) => c.id));
    const fresh = await reloadCustomers();
    const added = fresh.find((c) => !before.has(c.id));
    if (added) setCustomerId(String(added.id));
    setCreatingCustomer(false);
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!customerId) return setError("Choose a customer for this job.");
    if (!form.jobName.trim()) return setError("Give the job a name.");
    const body: Record<string, unknown> = {
      customerId,
      ...form,
      goodsOrdered,
      lineItems: lines
        .filter((l) => l.itemName.trim())
        .map((l) => ({ ...l, quantity: Number(l.quantity), unitPrice: Number(l.unitPrice) })),
      taxRate: Number(taxRate) || 0,
      shipToAddress: shipTo,
    };
    if (job) body.status = status;
    void submit(() => (job ? api("PATCH", `/api/portal/jobs/${job.id}`, body) : api("POST", "/api/portal/jobs", body)));
  }

  return (
    <>
      <ModalFrame
        close={close}
        footer={
          <>
            {job ? (
              confirmingDelete ? (
                <span className="portal-row-actions push-left">
                  <span className="portal-muted small">Delete this job?</span>
                  <button
                    className="portal-btn small danger"
                    disabled={busy}
                    onClick={() => void submit(() => api("DELETE", `/api/portal/jobs/${job.id}`))}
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
            <button className="portal-btn primary" disabled={busy} onClick={save} type="button">{job ? "Save" : "Add job"}</button>
          </>
        }
        title={job ? (job.jobName || "Untitled job") : "New job"}
        wide
      >
        {job ? <p className="portal-muted small">Created {fmtCreatedDate(job.createdAt)}</p> : null}

        <label className="portal-field">
          Customer name
          <CustomerCombobox
            customers={customers}
            onChange={setCustomerId}
            onCreateNew={() => setCreatingCustomer(true)}
            value={customerId}
          />
        </label>

        <label className="portal-field">Job name<input autoFocus onChange={set("jobName")} value={form.jobName} /></label>

        <div className="portal-row">
          <label className="portal-field">Contact name<input onChange={set("contactName")} value={form.contactName} /></label>
          <label className="portal-field">In hand date<input onChange={set("inHandDate")} type="date" value={form.inHandDate} /></label>
        </div>

        <div className="portal-row">
          <label className="portal-field">
            Goods ordered?
            <select onChange={(e) => setGoodsOrdered(e.target.value === "yes")} value={goodsOrdered ? "yes" : "no"}>
              <option value="no">No</option>
              <option value="yes">Yes</option>
            </select>
          </label>
          <label className="portal-field">PO numbers<input onChange={set("poNumbers")} value={form.poNumbers} /></label>
        </div>

        <div className="portal-row">
          <label className="portal-field">
            Decoration type
            <input list="job-decoration-types" onChange={set("decorationType")} value={form.decorationType} />
            <datalist id="job-decoration-types">
              {suggestions.decorationTypes.map((d) => <option key={d} value={d} />)}
            </datalist>
          </label>
          <label className="portal-field">Quantity<input min={0} onChange={set("quantity")} step={1} type="number" value={form.quantity} /></label>
        </div>

        <div className="portal-row">
          <label className="portal-field">
            Production facility
            <input list="job-production-facilities" onChange={set("productionFacility")} value={form.productionFacility} />
            <datalist id="job-production-facilities">
              {suggestions.productionFacilities.map((f) => <option key={f} value={f} />)}
            </datalist>
          </label>
          <label className="portal-field">
            Production date
            <input onChange={set("productionDate")} type="date" value={form.productionDate} />
          </label>
        </div>

        <div className="portal-row">
          <label className="portal-field">
            Sales Order Number
            <input
              onChange={set("salesOrderNumber")}
              placeholder={job ? "" : "Leave blank to auto-assign the next number"}
              value={form.salesOrderNumber}
            />
          </label>
          <label className="portal-field">Invoice Number<input onChange={set("invoiceNumber")} value={form.invoiceNumber} /></label>
        </div>

        {job ? (
          <label className="portal-field">
            Stage
            <select onChange={(e) => setStatus(e.target.value as JobStatus)} value={status}>
              {STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </label>
        ) : null}

        <label className="portal-field">Notes<textarea onChange={set("notes")} rows={3} value={form.notes} /></label>

        {error ? <p className="portal-msg err" role="alert">{error}</p> : null}

        <nav aria-label="Job details" className="portal-tabs" role="tablist">
          <button aria-selected={tab === "items"} onClick={() => setTab("items")} role="tab" type="button">Items</button>
          <button aria-selected={tab === "shipping"} onClick={() => setTab("shipping")} role="tab" type="button">Shipping</button>
          <button aria-selected={tab === "payments"} onClick={() => setTab("payments")} role="tab" type="button">Payments</button>
          <button aria-selected={tab === "shipment"} onClick={() => setTab("shipment")} role="tab" type="button">Shipment Information</button>
        </nav>

        <section className="portal-panel" hidden={tab !== "items"}>
          <div className="portal-panel-head"><h2>Line items</h2></div>
          <div className="portal-panel-body">
            {lines.map((l, i) => (
              <div className="portal-row" key={i}>
                <label className="portal-field">
                  Item name
                  <ItemNameField
                    onChange={(itemName) => setLines(lines.map((x, j) => (j === i ? { ...x, itemName } : x)))}
                    onPick={(item: CatalogItem) =>
                      setLines(lines.map((x, j) => (j === i ? { ...x, itemName: item.displayName || item.itemNumber } : x)))
                    }
                    value={l.itemName}
                  />
                </label>
                <label className="portal-field">
                  Description
                  <textarea
                    onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))}
                    rows={2}
                    value={l.description}
                  />
                </label>
                <label className="portal-field">
                  Color
                  <input
                    onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, color: e.target.value } : x)))}
                    value={l.color}
                  />
                </label>
                <label className="portal-field">
                  Size
                  <input
                    onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, size: e.target.value } : x)))}
                    value={l.size}
                  />
                </label>
                <label className="portal-field">
                  Qty
                  <input
                    min={1}
                    onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))}
                    type="number"
                    value={l.quantity}
                  />
                </label>
                <label className="portal-field">
                  Unit price ($)
                  <input
                    min={0}
                    onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, unitPrice: e.target.value } : x)))}
                    step={0.01}
                    type="number"
                    value={l.unitPrice}
                  />
                </label>
                <label className="portal-field">
                  Tax category
                  <select
                    onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, taxCategory: e.target.value } : x)))}
                    value={l.taxCategory}
                  >
                    <option value="">Needs review…</option>
                    {TAX_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                  </select>
                </label>
                <label className="portal-check">
                  <input
                    checked={l.taxable}
                    onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, taxable: e.target.checked } : x)))}
                    type="checkbox"
                  />
                  Taxable
                </label>
                <button
                  aria-label="Duplicate this line"
                  className="portal-btn small"
                  onClick={() => setLines([...lines.slice(0, i + 1), { ...l }, ...lines.slice(i + 1)])}
                  type="button"
                >
                  Duplicate
                </button>
                {lines.length > 1 ? (
                  <button aria-label="Remove line" className="portal-btn small danger" onClick={() => setLines(lines.filter((_, j) => j !== i))} type="button">
                    Remove
                  </button>
                ) : null}
              </div>
            ))}
            <button className="portal-btn small" onClick={() => setLines([...lines, emptyJobLine()])} type="button">Add line item</button>

            <div className="portal-row">
              <label className="portal-field">
                Tax rate (%){job?.taxOverrideAmount != null ? <span className="portal-muted small"> (overridden below)</span> : null}
                <input max={100} min={0} onChange={(e) => setTaxRate(e.target.value)} step={0.01} type="number" value={taxRate} />
              </label>
              <div className="portal-copy"><span className="portal-eyebrow">Subtotal</span><span>{currency.format(subtotal)}</span></div>
              <div className="portal-copy"><span className="portal-eyebrow">{job?.taxOverrideAmount != null ? "Tax (per item)" : "Tax"}</span><span>{currency.format(taxAmount)}</span></div>
              <div className="portal-copy"><span className="portal-eyebrow">Total</span><span>{currency.format(total)}</span></div>
            </div>

            {job?.taxOverrideAmount != null ? (
              <p className="portal-muted small">
                {job.taxEstimate?.state ?? "FL/NY"} sales tax calculated per item: {currency.format(job.taxOverrideAmount)}
                {job.taxEstimate?.jurisdiction ? ` (${job.taxEstimate.jurisdiction})` : ""}
                {" -- "}this replaces the manual tax rate above on this invoice. Edit line items or ship-to and save to recalculate.
              </p>
            ) : job?.taxEstimate ? (
              <p className="portal-muted small">
                Sandbox {job.taxEstimate.state} sales tax estimate: {" "}
                {job.taxEstimate.status === "calculated" && job.taxEstimate.estimatedTax != null
                  ? `${currency.format(job.taxEstimate.estimatedTax)} (${job.taxEstimate.jurisdiction ?? "jurisdiction unresolved"})`
                  : `${job.taxEstimate.status} -- ${job.taxEstimate.reason}`}
                {job.taxEstimate.flags.length ? ` · ${job.taxEstimate.flags.join("; ")}` : ""}
                {" -- "}not charged on this job (see Sales Tax settings).
              </p>
            ) : null}

            {job ? (
              <div className="portal-row-actions">
                <a className="portal-btn" href={`/api/portal/jobs/${job.id}/pdf`} rel="noreferrer" target="_blank">
                  Export Sales Order PDF
                </a>
                <a className="portal-btn" href={`/api/portal/jobs/${job.id}/invoice`} rel="noreferrer" target="_blank">
                  Export Invoice PDF
                </a>
              </div>
            ) : null}
          </div>
        </section>

        <section className="portal-panel" hidden={tab !== "shipping"}>
          <div className="portal-panel-head">
            <h2>Ship to</h2>
            {selectedCustomer ? (
              <button className="portal-btn small" onClick={() => setShipTo(selectedCustomer.shippingAddress)} type="button">
                Use customer&apos;s address
              </button>
            ) : null}
          </div>
          <div className="portal-panel-body">
            <p className="portal-hint">Leave blank to use the customer&apos;s shipping address automatically.</p>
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
          </div>
        </section>

        {job ? <JobOrderConfirmationSection job={job} onChanged={onSaved} /> : null}

        <div hidden={tab !== "payments"}>
          {job ? (
            <JobPaymentSection enabledProviders={enabledProviders} job={job} onChanged={onSaved} />
          ) : (
            <p className="portal-muted small">Save the job first to request or track payments.</p>
          )}
        </div>

        <div hidden={tab !== "shipment"}>
          {job ? <JobShippingSection job={job} onChanged={onSaved} /> : <p className="portal-muted small">Save the job first to record shipments.</p>}
        </div>

        {job ? (
          <TasksSection
            currentUserName={currentUserName}
            jobId={job.id}
            onChanged={reloadTasks}
            staffUsers={staffUsers}
            tasks={tasks.filter((t) => t.jobId === job.id)}
          />
        ) : null}

        {job ? <JobFilesSection job={job} onChanged={onSaved} /> : null}

        {job ? <JobActivityLog job={job} onAdded={onSaved} /> : null}
      </ModalFrame>
      {creatingCustomer ? (
        <CustomerModal
          close={() => setCreatingCustomer(false)}
          customer={null}
          customers={customers}
          onSaved={handleCustomerCreated}
          salesReps={salesReps}
        />
      ) : null}
    </>
  );
}

/** Creates Stripe checkout links for a job and lists past payment requests with their status. */
function JobPaymentSection({
  job,
  onChanged,
  enabledProviders,
}: {
  job: Job;
  onChanged: () => Promise<void>;
  enabledProviders: JobPaymentProvider[];
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<number | null>(null);
  const [provider, setProvider] = useState<"paypal" | "stripe">(enabledProviders[0] || "paypal");
  const balanceDue = jobBalanceDue(job);
  const currentTotal = jobTotal(job);
  const [amount, setAmount] = useState(balanceDue.toFixed(2));
  // Re-suggests the current outstanding balance whenever it changes (a new payment requested, or one
  // collected) -- but only while staff haven't typed a custom amount of their own.
  const [amountTouched, setAmountTouched] = useState(false);
  useEffect(() => {
    if (!amountTouched) setAmount(balanceDue.toFixed(2));
  }, [job.id, balanceDue, amountTouched]);
  const [invoiceLink, setInvoiceLink] = useState("");
  const [invoiceLinkBusy, setInvoiceLinkBusy] = useState(true);
  const [invoiceLinkError, setInvoiceLinkError] = useState("");

  // Fetches (and lazily creates, server-side) this job's invoice-link token as soon as the panel
  // opens, rather than waiting for a button click -- the token is stable once created, so there's
  // nothing to decide by hand.
  useEffect(() => {
    let cancelled = false;
    setInvoiceLinkBusy(true);
    setInvoiceLinkError("");
    api<{ url: string }>("GET", `/api/portal/jobs/${job.id}/invoice-link`)
      .then((data) => {
        if (!cancelled) setInvoiceLink(data.url);
      })
      .catch((err) => {
        if (!cancelled) setInvoiceLinkError(err instanceof Error ? err.message : "Couldn't get the invoice link.");
      })
      .finally(() => {
        if (!cancelled) setInvoiceLinkBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [job.id]);

  async function requestPayment() {
    setBusy(true);
    setError("");
    try {
      await api("POST", `/api/portal/jobs/${job.id}/payment`, { provider, amount });
      setAmountTouched(false);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't create a payment link.");
    } finally {
      setBusy(false);
    }
  }

  async function setOverride(value: JobPaymentOverride) {
    setBusy(true);
    setError("");
    try {
      await api("PATCH", `/api/portal/jobs/${job.id}/payment-override`, { paymentOverride: value });
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't update the payment status.");
    } finally {
      setBusy(false);
    }
  }

  async function deletePayment(paymentId: number) {
    setBusy(true);
    setError("");
    try {
      await api("DELETE", `/api/portal/jobs/${job.id}/payment/${paymentId}`);
      setConfirmingDeleteId(null);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't delete that payment link.");
    } finally {
      setBusy(false);
    }
  }

  const collected = jobAmountPaid(job);

  return (
    <div className="portal-files-section">
      <span className="portal-eyebrow">Payment</span>
      <p className="portal-muted small">
        {currency.format(collected)} collected of {currency.format(currentTotal)}
        {balanceDue > 0 ? ` · ${currency.format(balanceDue)} due` : ""}
      </p>
      <label className="portal-field">
        Payment status
        <select
          disabled={busy}
          onChange={(e) => void setOverride(e.target.value === "auto" ? null : (e.target.value as JobPaymentOverride))}
          value={job.paymentOverride ?? "auto"}
        >
          <option value="auto">Automatic (from PayPal/Stripe)</option>
          <option value="paid">Mark as Paid</option>
          <option value="not_paid">Mark as Not Paid</option>
        </select>
      </label>
      {job.paymentOverride ? (
        <p className="portal-hint">
          Not every job needs prepayment -- this overrides the badge shown on the board and the invoice PDF.
        </p>
      ) : null}
      <div className="portal-row-actions">
        {enabledProviders.length > 1 ? (
          <select aria-label="Payment processor" disabled={busy} onChange={(e) => setProvider(e.target.value as "paypal" | "stripe")} value={provider}>
            {enabledProviders.map((p) => (
              <option key={p} value={p}>{p === "paypal" ? "PayPal" : "Stripe"}</option>
            ))}
          </select>
        ) : null}
        <input
          aria-label="Amount to request"
          disabled={busy}
          onChange={(e) => {
            setAmount(e.target.value);
            setAmountTouched(true);
          }}
          step="0.01"
          type="number"
          value={amount}
        />
        <button className="portal-btn" disabled={busy} onClick={() => void requestPayment()} type="button">
          {busy ? "Creating link…" : `Request Payment${enabledProviders.length === 1 ? ` via ${enabledProviders[0] === "paypal" ? "PayPal" : "Stripe"}` : ""}`}
        </button>
      </div>
      {amountTouched && Math.abs(Number(amount) - balanceDue) > 0.005 ? (
        <p className="portal-hint">
          Requesting a custom amount instead of the {currency.format(balanceDue)} balance due.
        </p>
      ) : null}
      {invoiceLink ? (
        <CopyField label="Invoice link (view & pay)" value={invoiceLink} />
      ) : invoiceLinkBusy ? (
        <p className="portal-muted small">Getting invoice link…</p>
      ) : (
        <p className="portal-msg err" role="alert">{invoiceLinkError || "Couldn't get the invoice link."}</p>
      )}
      <p className="portal-hint">
        Share this link with the customer -- it shows the invoice and lets them pay directly (PayPal or Stripe), no
        login needed.
      </p>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}
      {job.payments.length ? (
        <ul className="portal-payment-list">
          {job.payments.map((p) => (
            <li key={p.id}>
              <div className="portal-payment-meta">
                <span className={`portal-pill ${PAYMENT_STATUS_PILL[p.status]}`}>{PAYMENT_STATUS_LABEL[p.status]}</span>
                <span className="portal-pill">
                  {p.provider === "helcim" ? "Helcim" : p.provider === "paypal" ? "PayPal" : "Stripe"}
                </span>
                <span className="portal-muted small">
                  {currency.format(p.amount)} · {fmtCreatedDate(p.createdAt)} · by {p.createdBy}
                </span>
                {p.status !== "paid" ? (
                  confirmingDeleteId === p.id ? (
                    <span className="portal-row-actions">
                      <span className="portal-muted small">Delete this link?</span>
                      <button className="portal-btn small danger" disabled={busy} onClick={() => void deletePayment(p.id)} type="button">
                        Delete
                      </button>
                      <button className="portal-btn small" onClick={() => setConfirmingDeleteId(null)} type="button">Cancel</button>
                    </span>
                  ) : (
                    <button className="portal-btn small danger" onClick={() => setConfirmingDeleteId(p.id)} type="button">
                      Delete
                    </button>
                  )
                ) : null}
              </div>
              {p.status === "pending" && p.checkoutUrl ? <CopyField label="Checkout link" value={p.checkoutUrl} /> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="portal-muted small">No payment requests yet.</p>
      )}
    </div>
  );
}

/** A button to manually email the customer an order confirmation -- for jobs entered directly on the Job Board, since those skip the automatic email online checkout sends on capture. */
function JobOrderConfirmationSection({ job, onChanged }: { job: Job; onChanged: () => Promise<void> }) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function send() {
    setSending(true);
    setError("");
    setMessage("");
    try {
      await api("POST", `/api/portal/jobs/${job.id}/order-confirmation/notify`);
      setMessage("Order confirmation sent.");
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send the order confirmation.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="portal-files-section">
      <span className="portal-eyebrow">Order Confirmation</span>
      <div className="portal-row-actions">
        <button className="portal-btn primary" disabled={sending || !job.customerId} onClick={() => void send()} type="button">
          {sending ? "Sending…" : "Send Order Confirmation"}
        </button>
      </div>
      {!job.customerId ? <p className="portal-muted small">Add a customer to this job before sending.</p> : null}
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}
      {message ? <p className="portal-msg ok">{message}</p> : null}
      {job.orderConfirmationSentAt ? (
        <p className="portal-muted small">Last sent {fmtCreatedDate(job.orderConfirmationSentAt)}.</p>
      ) : null}
    </div>
  );
}

/** Tracking numbers for a job's shipment (one per carton, if there's more than one), with a best-effort carrier guess, and a button to email the customer their items and tracking. */
function JobShippingSection({ job, onChanged }: { job: Job; onChanged: () => Promise<void> }) {
  const [trackingNumber, setTrackingNumber] = useState("");
  const [carrier, setCarrier] = useState("");
  const [carrierTouched, setCarrierTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notifying, setNotifying] = useState(false);
  const [error, setError] = useState("");
  const [notifyMessage, setNotifyMessage] = useState("");

  function onTrackingChange(value: string) {
    setTrackingNumber(value);
    if (!carrierTouched) setCarrier(detectCarrier(value));
  }

  async function addTracking() {
    if (!trackingNumber.trim()) return;
    setBusy(true);
    setError("");
    try {
      await api("POST", `/api/portal/jobs/${job.id}/shipments`, { trackingNumber, carrier });
      setTrackingNumber("");
      setCarrier("");
      setCarrierTouched(false);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't add that tracking number.");
    } finally {
      setBusy(false);
    }
  }

  async function removeTracking(shipmentId: number) {
    setBusy(true);
    setError("");
    try {
      await api("DELETE", `/api/portal/jobs/${job.id}/shipments/${shipmentId}`);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't remove that tracking number.");
    } finally {
      setBusy(false);
    }
  }

  async function notifyCustomer() {
    setNotifying(true);
    setError("");
    setNotifyMessage("");
    try {
      await api("POST", `/api/portal/jobs/${job.id}/shipments/notify`);
      setNotifyMessage("Shipment notification sent.");
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send the shipment notification.");
    } finally {
      setNotifying(false);
    }
  }

  return (
    <div className="portal-files-section">
      <span className="portal-eyebrow">Shipping</span>
      <div className="portal-row-actions">
        <input
          onChange={(e) => onTrackingChange(e.target.value)}
          placeholder="Tracking number"
          value={trackingNumber}
        />
        <select
          onChange={(e) => {
            setCarrier(e.target.value);
            setCarrierTouched(true);
          }}
          value={carrier}
        >
          <option value="">Carrier…</option>
          {CARRIERS.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <button className="portal-btn" disabled={busy || !trackingNumber.trim()} onClick={() => void addTracking()} type="button">
          {busy ? "Adding…" : "Add"}
        </button>
      </div>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}
      {job.shipments.length ? (
        <ul className="portal-payment-list">
          {job.shipments.map((s) => {
            const url = carrierTrackingUrl(s.carrier, s.trackingNumber);
            return (
              <li key={s.id}>
                <div className="portal-payment-meta">
                  <span className="portal-pill ok">{s.carrier || "Unknown carrier"}</span>
                  <span className="portal-muted small">
                    {url ? (
                      <a href={url} rel="noreferrer" target="_blank">{s.trackingNumber}</a>
                    ) : (
                      s.trackingNumber
                    )}
                  </span>
                  <button className="portal-btn small danger" onClick={() => void removeTracking(s.id)} type="button">
                    Remove
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="portal-muted small">No tracking numbers yet.</p>
      )}
      <div className="portal-row-actions">
        <button
          className="portal-btn primary"
          disabled={notifying || !job.shipments.length}
          onClick={() => void notifyCustomer()}
          type="button"
        >
          {notifying ? "Sending…" : "Send Shipment Notification"}
        </button>
        {job.shipments.length ? (
          <a className="portal-btn" href={`/api/portal/jobs/${job.id}/shipment-notification/pdf`} rel="noreferrer" target="_blank">
            Download PDF
          </a>
        ) : null}
      </div>
      {notifyMessage ? <p className="portal-msg ok">{notifyMessage}</p> : null}
      {job.shipmentNotifiedAt ? (
        <p className="portal-muted small">Last notified {fmtCreatedDate(job.shipmentNotifiedAt)}.</p>
      ) : null}
    </div>
  );
}

/** Drag-and-drop (or click to browse) file uploads for a job, with the uploaded list shown right below. */
function JobFilesSection({ job, onChanged }: { job: Job; onChanged: () => Promise<void> }) {
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [removingId, setRemovingId] = useState<number | null>(null);

  async function uploadFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList);
    if (!files.length) return;
    setUploading(true);
    setError("");
    try {
      for (const file of files) {
        const formData = new FormData();
        formData.append("file", file);
        const response = await fetch(`/api/portal/jobs/${job.id}/files`, { method: "POST", body: formData });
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
      await api("DELETE", `/api/portal/jobs/${job.id}/files/${fileId}`);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't remove that file.");
    } finally {
      setRemovingId(null);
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
      {job.files.length ? (
        <ul className="portal-file-list">
          {job.files.map((f) => (
            <li key={f.id}>
              <a href={fileHref(f)} rel="noreferrer" target="_blank">{f.fileName}</a>
              <span className="portal-muted small">{fmtFileSize(f.size)}</span>
              <button
                aria-label={`Remove ${f.fileName}`}
                disabled={removingId === f.id}
                onClick={() => void removeFile(f.id)}
                type="button"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="portal-muted small">No files yet.</p>
      )}
      {job.filesFolderId != null ? (
        <Link className="portal-link" href={`/portal/files/${job.filesFolderId}`}>View in Files →</Link>
      ) : null}
    </div>
  );
}

/** A collapsed-by-default log of who made what comments and changes on a job -- closed until "Log details" is clicked. */
function JobActivityLog({ job, onAdded }: { job: Job; onAdded: () => Promise<void> }) {
  const [body, setBody] = useState("");
  const { busy, error, submit } = useSubmit(async () => {
    await onAdded();
    setBody("");
  });

  return (
    <details className="portal-log-details">
      <summary>Log details{job.activities.length ? ` (${job.activities.length})` : ""}</summary>
      <div className="portal-activity-section">
        <div className="portal-activity-list">
          {job.activities.length ? (
            job.activities.map((a) => (
              <div className="portal-activity" key={a.id}>
                <div className="portal-activity-head">
                  <span>{JOB_ACTIVITY_LABEL[a.kind]} · {a.createdBy}</span>
                  <span>{fmtLogDate(a.createdAt)}</span>
                </div>
                <p>{a.body}</p>
              </div>
            ))
          ) : (
            <p className="portal-muted small">Nothing logged yet.</p>
          )}
        </div>
        <form
          className="portal-activity-add"
          onSubmit={(e) => {
            e.preventDefault();
            if (!body.trim()) return;
            void submit(() => api("POST", `/api/portal/jobs/${job.id}/activities`, { body }));
          }}
        >
          <input
            aria-label="Add a comment to the log"
            onChange={(e) => setBody(e.target.value)}
            placeholder="Add a comment…"
            value={body}
          />
          <button className="portal-btn small primary" disabled={busy || !body.trim()} type="submit">Log it</button>
        </form>
        {error ? <p className="portal-msg err" role="alert">{error}</p> : null}
      </div>
    </details>
  );
}
