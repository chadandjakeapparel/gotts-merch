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
      (token, email, name, product_id, color_id, design, quantities, rush_id, price_cents)
    values (
      ${token}, ${email}, ${name}, ${input.productId}, ${input.colorId},
      ${sql.json(designJson)}, ${sql.json(input.quantities)}, ${input.rushId}, ${Math.round(input.priceCents)}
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

/** Every saved-design link, newest activity first, for staff review at /portal/admin/saved-designs. */
export async function listDesignerSavedDesignThreads(): Promise<SavedDesignThread[]> {
  const sql = await db();
  const rows = await sql`select * from designer_saved_designs order by token, created_at desc`;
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
