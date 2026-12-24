"use client";

import { useState } from "react";
import type { EmailSettings } from "@/lib/portal/email-settings";
import { api } from "@/components/portal/api";

const EMAIL_KINDS: {
  from: keyof EmailSettings;
  subject: keyof EmailSettings;
  body: keyof EmailSettings;
  label: string;
  hint: string;
  placeholders: string;
}[] = [
  {
    from: "orderConfirmationFrom",
    subject: "orderConfirmationSubject",
    body: "orderConfirmationBody",
    label: "Order confirmation",
    hint: 'Sent right after a paid online order, and whenever staff click "Send Order Confirmation" on a job.',
    placeholders: "{{customer_name}}, {{order_number}}",
  },
  {
    from: "shipmentConfirmationFrom",
    subject: "shipmentConfirmationSubject",
    body: "shipmentConfirmationBody",
    label: "Shipment confirmation",
    hint: 'Sent when staff click "Send Shipment Notification" on a job with tracking added.',
    placeholders: "{{customer_name}}, {{order_number}}",
  },
  {
    from: "processingStartedFrom",
    subject: "processingStartedSubject",
    body: "processingStartedBody",
    label: "Order in production",
    hint: "Sent automatically once staff mark a job as started.",
    placeholders: "{{customer_name}}, {{order_number}}",
  },
  {
    from: "savedDesignLinkFrom",
    subject: "savedDesignLinkSubject",
    body: "savedDesignLinkBody",
    label: "Saved design link",
    hint: "Sent when a customer asks to email themselves a link back to an in-progress design.",
    placeholders: "{{link}} (becomes a clickable link)",
  },
  {
    from: "exemptionCertificateRequestFrom",
    subject: "exemptionCertificateRequestSubject",
    body: "exemptionCertificateRequestBody",
    label: "Exemption certificate request",
    hint: 'Sent from the Sales Tax page when staff request a tax exemption certificate upload from a customer.',
    placeholders: "{{customer_name}}, {{state}}, {{link}} (becomes a clickable link)",
  },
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
        The sender address, subject, and copy for each kind of outgoing email. A sender address&apos;s domain must
        already be verified in Resend, or sends from it will fail. Use the placeholders shown for each email to drop
        in the customer&apos;s name, order number, or link -- they&apos;re filled in automatically when the email
        sends.
      </p>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}

      {EMAIL_KINDS.map(({ from, subject, body, label, hint, placeholders }) => (
        <section className="portal-panel" key={from}>
          <div className="portal-panel-head"><h2>{label}</h2></div>
          <div className="portal-panel-body">
            <p className="portal-hint">{hint}</p>
            <label className="portal-field">
              From
              <input onChange={(e) => update(from, e.target.value)} placeholder="Gotts Merch <notifications@gottsmerch.com>" value={form[from]} />
            </label>
            <label className="portal-field">
              Subject
              <input onChange={(e) => update(subject, e.target.value)} value={form[subject]} />
            </label>
            <label className="portal-field">
              Body
              <textarea onChange={(e) => update(body, e.target.value)} rows={4} value={form[body]} />
              <span className="portal-hint">Placeholders: {placeholders}</span>
            </label>
          </div>
        </section>
      ))}

      <div className="portal-row">
        <button className="portal-btn primary" disabled={saveState === "saving"} type="submit">
          {saveState === "saving" ? "Saving…" : "Save"}
        </button>
        {saveState === "saved" ? <p className="portal-msg ok">Saved ✓</p> : null}
      </div>
    </form>
  );
}
