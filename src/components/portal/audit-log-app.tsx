"use client";

import { useMemo, useState } from "react";
import { api } from "./api";

type AuditEntry = {
  id: number;
  createdAt: string;
  actorLabel: string;
  action: string;
  summary: string;
  meta: Record<string, unknown>;
};

function fmtDateTime(value: string) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

export function AuditLogApp({ initialEntries }: { initialEntries: AuditEntry[] }) {
  const [entries, setEntries] = useState(initialEntries);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function refresh() {
    setBusy(true);
    setError("");
    try {
      const res = await api<{ entries: AuditEntry[] }>("GET", "/api/portal/admin/audit-log");
      setEntries(res.entries);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't load the audit log.");
    } finally {
      setBusy(false);
    }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) => `${e.actorLabel} ${e.action} ${e.summary}`.toLowerCase().includes(q));
  }, [entries, query]);

  return (
    <div className="portal-admin">
      <div className="portal-title-row">
        <div>
          <span className="portal-eyebrow">Staff</span>
          <h1>Audit log</h1>
          <p className="portal-muted">
            Who did what, and when, for sensitive actions -- deleting a client or login, changing a role or permission, resetting a
            password or 2FA, posting to Mercury Books, and switching a state&apos;s sales tax on or off.
          </p>
        </div>
      </div>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}

      <div className="portal-toolbar">
        <input
          aria-label="Filter the audit log"
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter by who, action, or detail…"
          type="search"
          value={query}
        />
        <button className="portal-btn small" disabled={busy} onClick={() => void refresh()} type="button">
          {busy ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      <section className="portal-panel">

        {filtered.length ? (
          <div className="portal-table-wrap">
            <table className="portal-table compact">
              <thead>
                <tr><th>When</th><th>Who</th><th>Action</th><th>Details</th></tr>
              </thead>
              <tbody>
                {filtered.map((e) => (
                  <tr key={e.id}>
                    <td>{fmtDateTime(e.createdAt)}</td>
                    <td>{e.actorLabel}</td>
                    <td><span className="portal-tag">{e.action}</span></td>
                    <td>{e.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="portal-muted small">{entries.length ? "Nothing matches that filter." : "Nothing logged yet."}</p>
        )}
      </section>
    </div>
  );
}
