import { db } from "./db";

export type EmailKind =
  | "order_confirmation"
  | "shipment_confirmation"
  | "processing_started"
  | "saved_design_link"
  | "exemption_certificate_request";

export interface EmailSettings {
  orderConfirmationFrom: string;
  orderConfirmationSubject: string;
  orderConfirmationBody: string;
  shipmentConfirmationFrom: string;
  shipmentConfirmationSubject: string;
  shipmentConfirmationBody: string;
  processingStartedFrom: string;
  processingStartedSubject: string;
  processingStartedBody: string;
  savedDesignLinkFrom: string;
  savedDesignLinkSubject: string;
  savedDesignLinkBody: string;
  exemptionCertificateRequestFrom: string;
  exemptionCertificateRequestSubject: string;
  exemptionCertificateRequestBody: string;
}

const DEFAULT_FROM = "Gotts Merch <notifications@gottsmerch.com>";

const DEFAULTS: EmailSettings = {
  orderConfirmationFrom: DEFAULT_FROM,
  orderConfirmationSubject: "Your order is confirmed -- {{order_number}}",
  orderConfirmationBody:
    "Hi {{customer_name}}, your order {{order_number}} has been received and paid in full. We'll be in touch with next steps.",
  shipmentConfirmationFrom: DEFAULT_FROM,
  shipmentConfirmationSubject: "Your order has shipped -- {{order_number}}",
  shipmentConfirmationBody: "Hi {{customer_name}}, your order {{order_number}} has shipped! Here's what's on the way.",
  processingStartedFrom: DEFAULT_FROM,
  processingStartedSubject: "Your order is in production -- {{order_number}}",
  processingStartedBody:
    "Good news, {{customer_name}} -- your order {{order_number}} is now in production. We'll let you know as soon as it ships.",
  savedDesignLinkFrom: DEFAULT_FROM,
  savedDesignLinkSubject: "Your saved design",
  savedDesignLinkBody: "Here's the link back to the design you just saved. Open it any time to keep editing: {{link}}",
  exemptionCertificateRequestFrom: DEFAULT_FROM,
  exemptionCertificateRequestSubject: "Please upload your {{state}} sales tax exemption certificate",
  exemptionCertificateRequestBody:
    "Hi {{customer_name}}, to keep your account tax-exempt in {{state}} we need a current exemption certificate on file. Upload it here, no login needed: {{link}}",
};

const str = (v: unknown) => String(v ?? "");

function toEmailSettings(r: Record<string, unknown>): EmailSettings {
  return {
    orderConfirmationFrom: str(r.order_confirmation_from) || DEFAULTS.orderConfirmationFrom,
    orderConfirmationSubject: str(r.order_confirmation_subject) || DEFAULTS.orderConfirmationSubject,
    orderConfirmationBody: str(r.order_confirmation_body) || DEFAULTS.orderConfirmationBody,
    shipmentConfirmationFrom: str(r.shipment_confirmation_from) || DEFAULTS.shipmentConfirmationFrom,
    shipmentConfirmationSubject: str(r.shipment_confirmation_subject) || DEFAULTS.shipmentConfirmationSubject,
    shipmentConfirmationBody: str(r.shipment_confirmation_body) || DEFAULTS.shipmentConfirmationBody,
    processingStartedFrom: str(r.processing_started_from) || DEFAULTS.processingStartedFrom,
    processingStartedSubject: str(r.processing_started_subject) || DEFAULTS.processingStartedSubject,
    processingStartedBody: str(r.processing_started_body) || DEFAULTS.processingStartedBody,
    savedDesignLinkFrom: str(r.saved_design_link_from) || DEFAULTS.savedDesignLinkFrom,
    savedDesignLinkSubject: str(r.saved_design_link_subject) || DEFAULTS.savedDesignLinkSubject,
    savedDesignLinkBody: str(r.saved_design_link_body) || DEFAULTS.savedDesignLinkBody,
    exemptionCertificateRequestFrom: str(r.exemption_certificate_request_from) || DEFAULTS.exemptionCertificateRequestFrom,
    exemptionCertificateRequestSubject: str(r.exemption_certificate_request_subject) || DEFAULTS.exemptionCertificateRequestSubject,
    exemptionCertificateRequestBody: str(r.exemption_certificate_request_body) || DEFAULTS.exemptionCertificateRequestBody,
  };
}

/** The "From", subject, and body template used for each kind of outgoing email. A DB hiccup degrades to the shared defaults rather than failing whatever send asked for it. */
export async function getEmailSettings(): Promise<EmailSettings> {
  try {
    const sql = await db();
    const [row] = await sql`select * from email_settings where id = 1`;
    return row ? toEmailSettings(row) : DEFAULTS;
  } catch (error) {
    console.error("[email-settings]", error);
    return DEFAULTS;
  }
}

const KEYS_BY_KIND: Record<EmailKind, { from: keyof EmailSettings; subject: keyof EmailSettings; body: keyof EmailSettings }> = {
  order_confirmation: { from: "orderConfirmationFrom", subject: "orderConfirmationSubject", body: "orderConfirmationBody" },
  shipment_confirmation: { from: "shipmentConfirmationFrom", subject: "shipmentConfirmationSubject", body: "shipmentConfirmationBody" },
  processing_started: { from: "processingStartedFrom", subject: "processingStartedSubject", body: "processingStartedBody" },
  saved_design_link: { from: "savedDesignLinkFrom", subject: "savedDesignLinkSubject", body: "savedDesignLinkBody" },
  exemption_certificate_request: {
    from: "exemptionCertificateRequestFrom",
    subject: "exemptionCertificateRequestSubject",
    body: "exemptionCertificateRequestBody",
  },
};

export interface EmailTemplate {
  from: string;
  subject: string;
  body: string;
}

/** The configurable from/subject/body for one email kind -- {{placeholder}} tokens still unfilled, see fillTemplate/fillSubject. */
export async function getEmailTemplate(kind: EmailKind): Promise<EmailTemplate> {
  const settings = await getEmailSettings();
  const keys = KEYS_BY_KIND[kind];
  return { from: settings[keys.from], subject: settings[keys.subject], body: settings[keys.body] };
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * Fills {{placeholder}} tokens in a staff-edited plain-text template and turns
 * it into paragraph HTML -- a blank line starts a new paragraph, a single
 * line break becomes <br>. Both the template and every substituted value are
 * escaped, so editing copy in the portal can never break the surrounding
 * email markup or inject something live.
 */
export function fillTemplate(template: string, vars: Record<string, string>): string {
  const filled = escapeHtml(template).replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    const value = vars[key] ?? "";
    // {{link}} renders as a clickable link rather than plain escaped text --
    // every other placeholder is just substituted as escaped text.
    if (key === "link" && value) {
      const safe = escapeHtml(value);
      return `<a href="${safe}">${safe}</a>`;
    }
    return escapeHtml(value);
  });
  return filled
    .split(/\n\s*\n/)
    .map((para) => `<p>${para.trim().replace(/\n/g, "<br>")}</p>`)
    .join("\n");
}

/** Same placeholder fill as fillTemplate, but for a one-line email subject (no HTML, no paragraphs). */
export function fillSubject(template: string, vars: Record<string, string>): string {
  return template
    .replace(/\{\{(\w+)\}\}/g, (_, key: string) => vars[key] ?? "")
    .replace(/[\r\n]+/g, " ")
    .trim();
}

export type EmailSettingsInput = EmailSettings;

/** For /portal/admin/email-settings (staff-only): replaces the whole record. */
export async function updateEmailSettings(input: EmailSettingsInput): Promise<void> {
  const clean = (v: string, max: number, fallback: string) => v.trim().slice(0, max) || fallback;
  const s = {
    orderConfirmationFrom: clean(input.orderConfirmationFrom, 300, DEFAULTS.orderConfirmationFrom),
    orderConfirmationSubject: clean(input.orderConfirmationSubject, 300, DEFAULTS.orderConfirmationSubject),
    orderConfirmationBody: clean(input.orderConfirmationBody, 4000, DEFAULTS.orderConfirmationBody),
    shipmentConfirmationFrom: clean(input.shipmentConfirmationFrom, 300, DEFAULTS.shipmentConfirmationFrom),
    shipmentConfirmationSubject: clean(input.shipmentConfirmationSubject, 300, DEFAULTS.shipmentConfirmationSubject),
    shipmentConfirmationBody: clean(input.shipmentConfirmationBody, 4000, DEFAULTS.shipmentConfirmationBody),
    processingStartedFrom: clean(input.processingStartedFrom, 300, DEFAULTS.processingStartedFrom),
    processingStartedSubject: clean(input.processingStartedSubject, 300, DEFAULTS.processingStartedSubject),
    processingStartedBody: clean(input.processingStartedBody, 4000, DEFAULTS.processingStartedBody),
    savedDesignLinkFrom: clean(input.savedDesignLinkFrom, 300, DEFAULTS.savedDesignLinkFrom),
    savedDesignLinkSubject: clean(input.savedDesignLinkSubject, 300, DEFAULTS.savedDesignLinkSubject),
    savedDesignLinkBody: clean(input.savedDesignLinkBody, 4000, DEFAULTS.savedDesignLinkBody),
    exemptionCertificateRequestFrom: clean(
      input.exemptionCertificateRequestFrom,
      300,
      DEFAULTS.exemptionCertificateRequestFrom,
    ),
    exemptionCertificateRequestSubject: clean(
      input.exemptionCertificateRequestSubject,
      300,
      DEFAULTS.exemptionCertificateRequestSubject,
    ),
    exemptionCertificateRequestBody: clean(
      input.exemptionCertificateRequestBody,
      4000,
      DEFAULTS.exemptionCertificateRequestBody,
    ),
  };

  const sql = await db();
  await sql`
    update email_settings set
      order_confirmation_from = ${s.orderConfirmationFrom},
      order_confirmation_subject = ${s.orderConfirmationSubject},
      order_confirmation_body = ${s.orderConfirmationBody},
      shipment_confirmation_from = ${s.shipmentConfirmationFrom},
      shipment_confirmation_subject = ${s.shipmentConfirmationSubject},
      shipment_confirmation_body = ${s.shipmentConfirmationBody},
      processing_started_from = ${s.processingStartedFrom},
      processing_started_subject = ${s.processingStartedSubject},
      processing_started_body = ${s.processingStartedBody},
      saved_design_link_from = ${s.savedDesignLinkFrom},
      saved_design_link_subject = ${s.savedDesignLinkSubject},
      saved_design_link_body = ${s.savedDesignLinkBody},
      exemption_certificate_request_from = ${s.exemptionCertificateRequestFrom},
      exemption_certificate_request_subject = ${s.exemptionCertificateRequestSubject},
      exemption_certificate_request_body = ${s.exemptionCertificateRequestBody},
      updated_at = now()
    where id = 1`;
}
