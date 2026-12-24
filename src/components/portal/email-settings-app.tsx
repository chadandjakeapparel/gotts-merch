"use client";

import { useState } from "react";
import type { EmailSettings } from "@/lib/portal/email-settings";
import { api } from "@/components/portal/api";

const FIELDS: { key: keyof EmailSettings; label: string; hint: string }[] = [
  { key: "orderConfirmationFrom", label: "Order confirmation", hint: "Sent to the customer right after a paid online order." },
  { key: "shipmentConfirmationFrom", label: "Shipment confirmation", hint: "Sent when staff add tracking info on the Job Board." },
  { key: "processingStartedFrom", label: "Order in production", hint: "Sent automatically once staff mark a job as started." },
  { key: "savedDesignLinkFrom", label: "Saved design link", hint: "Sent when a customer asks to email themselves a link back to an in-progress design." },
];

export function EmailSettingsApp({ initial }: { initial: EmailSettings }) {
  const [form, setForm] = useState<EmailSettings>(initial);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState("");

  function update(key: keyof EmailSettings, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    setSaveState("saving");
    setError("");
    try {
      await api("PATCH", "/api/portal/admin/email-settings", form);
      setSaveState("saved");
      window.setTimeout(() => setSaveState("idle"), 2500);
    } catch (err) {
      setSaveState("error");
      setError(err instanceof Error ? err.message : "Save failed.");
    }
  }

  return (
    <form className="portal-crm" onSubmit={handleSave}>
      <div className="portal-title-row">
        <div>
          <span className="portal-eyebrow">Staff</span>
          <h1>Email settings</h1>
        </div>
      </div>
      <p className="portal-hint">
        The &quot;From&quot; address used for each kind of outgoing email. Each address&apos;s domain must already be
        verified in Resend, or sends from it will fail.
      </p>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}

      <section className="portal-panel">
        <div className="portal-panel-head"><h2>Sender addresses</h2></div>
        <div className="portal-panel-body">
          {FIELDS.map(({ key, label, hint }) => (
            <label className="portal-field" key={key}>
              {label}
              <input onChange={(e) => update(key, e.target.value)} placeholder="Gott's Merch <notifications@gottsmerch.com>" value={form[key]} />
              <span className="portal-hint">{hint}</span>
            </label>
          ))}
        </div>
      </section>

      <div className="portal-row">
        <button className="portal-btn primary" disabled={saveState === "saving"} type="submit">
          {saveState === "saving" ? "Saving…" : "Save"}
        </button>
        {saveState === "saved" ? <p className="portal-msg ok">Saved ✓</p> : null}
      </div>
    </form>
  );
}
