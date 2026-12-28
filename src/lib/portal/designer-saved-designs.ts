import { randomBytes } from "node:crypto";
import type { Design } from "@/components/designer/design-state";
import { db } from "./db";
import { sendEmail, wrapEmailHtml } from "./email";
import { fillSubject, fillTemplate, getEmailTemplate } from "./email-settings";
import { PortalError } from "./http";

export interface SavedDesignVersion {
  id: number;
  token: string;
  email: string;
  name: string;
  productId: string;
  colorId: string;
  design: Design;
  quantities: Record<string, number>;
  rushId: string | null;
  priceCents: number;
  createdAt: string;
  /** Set when a logged-in client saved this -- null for anonymous saves, or ones made before this existed. */
  customerId: number | null;
}

/** One link's worth of saves, newest first; `latest` is what the link shows when reopened. */
export interface SavedDesignThread {
  token: string;
  email: string;
  name: string;
  versions: SavedDesignVersion[];
  latest: SavedDesignVersion;
  firstSavedAt: string;
  lastSavedAt: string;
}

type Row = Record<string, unknown>;

function toVersion(r: Row): SavedDesignVersion {
  return {
    id: Number(r.id),
    token: String(r.token),
    email: String(r.email ?? ""),
    name: String(r.name ?? ""),
    productId: String(r.product_id),
    colorId: String(r.color_id),
    design: r.design as Design,
    quantities: r.quantities as Record<string, number>,
    rushId: r.rush_id == null ? null : String(r.rush_id),
    priceCents: Number(r.price_cents) || 0,
    createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
    customerId: r.customer_id == null ? null : Number(r.customer_id),
  };
}

export type SaveDesignInput = {
  token?: string;
  email: string;
  name: string;
  productId: string;
  colorId: string;
  design: Design;
  quantities: Record<string, number>;
  rushId: string | null;
  priceCents: number;
  /** The logged-in client's customer, if any, stamped automatically so they can find this again in the portal. */
  customerId?: number | null;
};

/** Saves one version of a customer's design, generating a new share token on first save. */
export async function saveDesignerDesign(input: SaveDesignInput): Promise<{ token: string }> {
  const email = input.email.trim().slice(0, 200);
  const name = input.name.trim().slice(0, 120);
  if (!input.productId || !input.colorId) throw new PortalError("Missing product or color.");
  const token = input.token?.trim() || randomBytes(18).toString("base64url");

  // Design is a plain serializable JSON shape, but as a named interface it
  // doesn't structurally match sql.json()'s recursive JSONValue type --
  // round-tripping through JSON gives it back as a plain `any`.
  const designJson = JSON.parse(JSON.stringify(input.design));

  const sql = await db();
  await sql`
    insert into designer_saved_designs
      (token, email, name, product_id, color_id, design, quantities, rush_id, price_cents, customer_id)
    values (
      ${token}, ${email}, ${name}, ${input.productId}, ${input.colorId},
      ${sql.json(designJson)}, ${sql.json(input.quantities)}, ${input.rushId}, ${Math.round(input.priceCents)},
      ${input.customerId ?? null}
    )`;
  return { token };
}

/** The latest saved version for a link token, or null if the token is unknown. */
export async function getLatestDesignerDesign(token: string): Promise<SavedDesignVersion | null> {
  if (!token) return null;
  const sql = await db();
  const [row] = await sql`
    select * from designer_saved_designs where token = ${token} order by created_at desc limit 1`;
  return row ? toVersion(row) : null;
}

function groupThreads(rows: Row[]): SavedDesignThread[] {
  const byToken = new Map<string, SavedDesignVersion[]>();
  for (const r of rows) {
    const version = toVersion(r);
    const list = byToken.get(version.token) ?? [];
    list.push(version);
    byToken.set(version.token, list);
  }
  const threads: SavedDesignThread[] = [];
  for (const [token, versions] of byToken) {
    const latest = versions[0];
    const oldest = versions[versions.length - 1];
    threads.push({
      token,
      email: latest.email,
      name: latest.name,
      versions,
      latest,
      firstSavedAt: oldest.createdAt,
      lastSavedAt: latest.createdAt,
    });
  }
  threads.sort((a, b) => (a.lastSavedAt < b.lastSavedAt ? 1 : -1));
  return threads;
}

/** Every saved-design link, newest activity first, for staff review at /portal/admin/saved-designs. */
export async function listDesignerSavedDesignThreads(): Promise<SavedDesignThread[]> {
  const sql = await db();
  const rows = await sql`select * from designer_saved_designs order by token, created_at desc`;
  return groupThreads(rows);
}

/**
 * Every saved-design thread belonging to this client login, for the
 * client-facing My Designs page -- matched by customer_id going forward
 * (stamped automatically when a logged-in client saves), falling back to
 * email for designs saved before that column existed.
 */
export async function listDesignerSavedDesignThreadsForClient(
  customerIds: number[],
  knownEmails: string[],
): Promise<SavedDesignThread[]> {
  const emails = [...new Set(knownEmails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  if (!customerIds.length && !emails.length) return [];
  const sql = await db();
  const rows = await sql`
    select * from designer_saved_designs
    where (customer_id is not null and customer_id in ${sql(customerIds.length ? customerIds : [0])})
       or (customer_id is null and lower(email) in ${sql(emails.length ? emails : [""])})
    order by token, created_at desc`;
  return groupThreads(rows);
}

/** Emails the customer a link back to their saved design. Best-effort -- a save still succeeds if this fails. */
export async function emailDesignerSaveLink(email: string, link: string): Promise<void> {
  const vars = { link };
  const template = await getEmailTemplate("saved_design_link");
  await sendEmail({
    to: email,
    from: template.from,
    subject: fillSubject(template.subject, vars),
    html: await wrapEmailHtml(fillTemplate(template.body, vars)),
  });
}
