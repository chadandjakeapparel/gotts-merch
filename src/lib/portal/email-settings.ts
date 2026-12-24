import { db } from "./db";

/** Keys match sendEmail's `from` lookup -- see getEmailFrom below. */
export type EmailKind = "order_confirmation" | "shipment_confirmation" | "processing_started" | "saved_design_link";

export interface EmailSettings {
  orderConfirmationFrom: string;
  shipmentConfirmationFrom: string;
  processingStartedFrom: string;
  savedDesignLinkFrom: string;
}

const DEFAULT_FROM = "Gott's Merch <notifications@gottsmerch.com>";
const BLANK: EmailSettings = {
  orderConfirmationFrom: DEFAULT_FROM,
  shipmentConfirmationFrom: DEFAULT_FROM,
  processingStartedFrom: DEFAULT_FROM,
  savedDesignLinkFrom: DEFAULT_FROM,
};

const str = (v: unknown) => String(v ?? "");

function toEmailSettings(r: Record<string, unknown>): EmailSettings {
  return {
    orderConfirmationFrom: str(r.order_confirmation_from) || DEFAULT_FROM,
    shipmentConfirmationFrom: str(r.shipment_confirmation_from) || DEFAULT_FROM,
    processingStartedFrom: str(r.processing_started_from) || DEFAULT_FROM,
    savedDesignLinkFrom: str(r.saved_design_link_from) || DEFAULT_FROM,
  };
}

/** The "From" address used for each kind of outgoing email. A DB hiccup degrades to the shared default rather than failing whatever send asked for it. */
export async function getEmailSettings(): Promise<EmailSettings> {
  try {
    const sql = await db();
    const [row] = await sql`select * from email_settings where id = 1`;
    return row ? toEmailSettings(row) : BLANK;
  } catch (error) {
    console.error("[email-settings]", error);
    return BLANK;
  }
}

const FROM_BY_KIND: Record<EmailKind, keyof EmailSettings> = {
  order_confirmation: "orderConfirmationFrom",
  shipment_confirmation: "shipmentConfirmationFrom",
  processing_started: "processingStartedFrom",
  saved_design_link: "savedDesignLinkFrom",
};

/** Convenience for a single send site -- e.g. `getEmailFrom("order_confirmation")`. */
export async function getEmailFrom(kind: EmailKind): Promise<string> {
  const settings = await getEmailSettings();
  return settings[FROM_BY_KIND[kind]];
}

export type EmailSettingsInput = EmailSettings;

/** For /portal/admin/email-settings (staff-only): replaces the whole record. */
export async function updateEmailSettings(input: EmailSettingsInput): Promise<void> {
  const clean = (v: string) => v.trim().slice(0, 300) || DEFAULT_FROM;
  const orderConfirmationFrom = clean(input.orderConfirmationFrom);
  const shipmentConfirmationFrom = clean(input.shipmentConfirmationFrom);
  const processingStartedFrom = clean(input.processingStartedFrom);
  const savedDesignLinkFrom = clean(input.savedDesignLinkFrom);

  const sql = await db();
  await sql`
    update email_settings set
      order_confirmation_from = ${orderConfirmationFrom},
      shipment_confirmation_from = ${shipmentConfirmationFrom},
      processing_started_from = ${processingStartedFrom},
      saved_design_link_from = ${savedDesignLinkFrom},
      updated_at = now()
    where id = 1`;
}
