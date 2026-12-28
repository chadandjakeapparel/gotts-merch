import { db } from "./db";

export type AuditActor = { id: number; email: string; name: string } | string;

export type AuditEntry = {
  id: number;
  createdAt: string;
  actorLabel: string;
  action: string;
  summary: string;
  meta: Record<string, unknown>;
};

function actorLabel(actor: AuditActor) {
  return typeof actor === "string" ? actor : `${actor.name || actor.email} <${actor.email}>`;
}

/**
 * Records a sensitive action -- client/login deletion, role and permission changes, password/2FA
 * resets, Mercury postings, sales-tax mode switches. Never throws: a logging hiccup should never
 * block (or roll back) the action it's trying to record, so a DB error here is swallowed and
 * only ever shows up in server logs.
 */
export async function recordAudit(actor: AuditActor, action: string, summary: string, meta: Record<string, unknown> = {}) {
  try {
    const sql = await db();
    const actorUserId = typeof actor === "string" ? null : actor.id;
    await sql`
      insert into audit_log (actor_label, actor_user_id, action, summary, meta)
      values (${actorLabel(actor)}, ${actorUserId}, ${action}, ${summary}, ${JSON.stringify(meta)})`;
  } catch (error) {
    console.error("[portal] audit log write failed", error);
  }
}

export async function listAuditLog(limit = 300): Promise<AuditEntry[]> {
  const sql = await db();
  const rows = await sql`select * from audit_log order by created_at desc limit ${limit}`;
  return rows.map((r) => ({
    id: Number(r.id),
    createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
    actorLabel: String(r.actor_label),
    action: String(r.action),
    summary: String(r.summary),
    meta: (r.meta as Record<string, unknown>) ?? {},
  }));
}
