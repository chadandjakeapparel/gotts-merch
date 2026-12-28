import { randomBytes } from "node:crypto";
import { type AuditActor, recordAudit } from "./audit";
import { hashPassword, temporaryPassword, type Role, type StaffRole } from "./auth";
import { db } from "./db";
import { PortalError } from "./http";
import type { ClientSummary, PortalUser, PortalUserAccess } from "./types";

type Row = Record<string, unknown>;

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);
const newWebhookKey = () => randomBytes(18).toString("base64url");

function toUser(r: Row): PortalUser {
  return {
    id: Number(r.id),
    email: String(r.email),
    name: String(r.name),
    role: r.role as PortalUser["role"],
    staffRole: r.role === "staff" ? (r.staff_role as PortalUser["staffRole"]) : null,
    clientId: r.client_id == null ? null : Number(r.client_id),
    mustChangePassword: Boolean(r.must_change_password),
    totpEnabled: Boolean(r.totp_enabled),
    isOwner: Boolean(r.is_owner),
    lastLoginAt: iso(r.last_login_at),
    createdAt: iso(r.created_at) || "",
  };
}

function toClientSummary(r: Row): ClientSummary {
  return {
    id: Number(r.id),
    name: String(r.name),
    webhookKey: String(r.webhook_key),
    itemCount: Number(r.item_count),
    units: Number(r.units),
    openOrders: Number(r.open_orders),
    userCount: Number(r.user_count),
  };
}

export async function listClients(): Promise<ClientSummary[]> {
  const sql = await db();
  const rows = await sql`
    select c.*,
      (select count(*)::int from items i where i.client_id = c.id) as item_count,
      (select coalesce(sum(qty), 0)::int from items i where i.client_id = c.id) as units,
      (select count(*)::int from orders o where o.client_id = c.id and o.status = 'open') as open_orders,
      (select count(*)::int from users u where u.client_id = c.id) as user_count
    from clients c
    order by lower(c.name)`;
  return rows.map(toClientSummary);
}

/** Just the given clients -- for a client login with access to more than one, to pick between them. */
export async function listClientsByIds(ids: number[]): Promise<ClientSummary[]> {
  if (!ids.length) return [];
  const sql = await db();
  const rows = await sql`
    select c.*,
      (select count(*)::int from items i where i.client_id = c.id) as item_count,
      (select coalesce(sum(qty), 0)::int from items i where i.client_id = c.id) as units,
      (select count(*)::int from orders o where o.client_id = c.id and o.status = 'open') as open_orders,
      (select count(*)::int from users u where u.client_id = c.id) as user_count
    from clients c
    where c.id = any(${ids})
    order by lower(c.name)`;
  return rows.map(toClientSummary);
}

/** Clients with no customer linked yet -- for mapping a pre-existing client (and its logins) onto a customer. */
export async function listUnlinkedClients(): Promise<ClientSummary[]> {
  const sql = await db();
  const rows = await sql`
    select c.*,
      (select count(*)::int from items i where i.client_id = c.id) as item_count,
      (select coalesce(sum(qty), 0)::int from items i where i.client_id = c.id) as units,
      (select count(*)::int from orders o where o.client_id = c.id and o.status = 'open') as open_orders,
      (select count(*)::int from users u where u.client_id = c.id) as user_count
    from clients c
    where not exists (select 1 from customers cu where cu.client_id = c.id)
    order by lower(c.name)`;
  return rows.map(toClientSummary);
}

export async function clientName(id: number) {
  const sql = await db();
  const [row] = await sql`select name from clients where id = ${id}`;
  return row ? String(row.name) : "";
}

export async function clientIdForWebhookKey(key: string) {
  if (!key) return null;
  const sql = await db();
  const [row] = await sql`select id from clients where webhook_key = ${key}`;
  return row ? Number(row.id) : null;
}

export async function renameClient(id: number, name: string) {
  if (!name) throw new PortalError("Give the client a name.");
  const sql = await db();
  const rows = await sql`update clients set name = ${name} where id = ${id} returning id`;
  if (!rows.length) throw new PortalError("That client no longer exists.", 404);
}

/** Issues a new JotForm link; the old one stops working. */
export async function rotateWebhookKey(id: number) {
  const sql = await db();
  const rows = await sql`update clients set webhook_key = ${newWebhookKey()} where id = ${id} returning id`;
  if (!rows.length) throw new PortalError("That client no longer exists.", 404);
}

/** Only allowed once the client is empty -- deleting one with real data would cascade-delete its items, orders and logins. */
export async function deleteClient(id: number, actor: AuditActor) {
  const sql = await db();
  const [row] = await sql`
    select c.name,
      (select count(*)::int from items i where i.client_id = c.id) as item_count,
      (select count(*)::int from orders o where o.client_id = c.id) as order_count,
      (select count(*)::int from users u where u.client_id = c.id) as user_count
    from clients c
    where c.id = ${id}`;
  if (!row) throw new PortalError("That client no longer exists.", 404);
  const itemCount = Number(row.item_count);
  const orderCount = Number(row.order_count);
  const userCount = Number(row.user_count);
  if (itemCount || orderCount || userCount) {
    throw new PortalError(
      `Can't delete this client -- it still has ${itemCount} style line(s), ${orderCount} order(s) and ${userCount} login(s). Remove those first.`,
    );
  }
  await sql`delete from clients where id = ${id}`;
  await recordAudit(actor, "client.delete", `Deleted client "${String(row.name)}" (#${id})`, { clientId: id });
}

/**
 * Makes sure exactly one staff login is flagged as the protected owner,
 * preferring whichever account's email matches PORTAL_ADMIN_EMAIL (the one
 * used to bootstrap the first login) over a guess at "the oldest row" --
 * precise and safe to call on every load, since it no-ops once an owner
 * is already set.
 */
async function ensureOwner() {
  const sql = await db();
  const [{ has_owner }] = await sql`select exists(select 1 from users where is_owner) as has_owner`;
  if (has_owner) return;
  const adminEmail = process.env.PORTAL_ADMIN_EMAIL?.trim().toLowerCase();
  const byEmail = adminEmail ? await sql`select id from users where role = 'staff' and lower(email) = ${adminEmail}` : [];
  const [target] = byEmail.length ? byEmail : await sql`select id from users where role = 'staff' order by created_at asc limit 1`;
  if (target) await sql`update users set is_owner = true where id = ${target.id}`;
}

export async function listUsers(): Promise<PortalUser[]> {
  const sql = await db();
  await ensureOwner();
  const rows = await sql`select * from users order by is_owner desc, role desc, lower(email)`;
  return rows.map(toUser);
}

/** A customer's own logins, for the Credentials panel on their customer page. */
export async function listUsersByClient(clientId: number): Promise<PortalUser[]> {
  const sql = await db();
  const rows = await sql`select * from users where client_id = ${clientId} order by lower(email)`;
  return rows.map(toUser);
}

/**
 * Every login that can act as this client: its own primary login(s) plus any
 * granted extra access via user_client_access -- e.g. someone who runs a
 * business and a separate personal account under one email, logging in once
 * and switching between both. Used by the Credentials panel so staff can see
 * and manage grants alongside this client's own logins.
 */
export async function listUserAccessByClient(clientId: number): Promise<PortalUserAccess[]> {
  const sql = await db();
  const primary = await sql`select * from users where client_id = ${clientId} order by lower(email)`;
  const granted = await sql`
    select u.* from user_client_access a join users u on u.id = a.user_id
    where a.client_id = ${clientId} order by lower(u.email)`;
  return [
    ...primary.map((r) => ({ ...toUser(r), access: "primary" as const })),
    ...granted.map((r) => ({ ...toUser(r), access: "granted" as const })),
  ];
}

/** Grants an existing client login access to another client, without changing its primary one. */
export async function grantClientAccess(email: string, clientId: number) {
  const sql = await db();
  const [user] = await sql`select id, role, client_id from users where lower(email) = ${email.trim().toLowerCase()}`;
  if (!user) throw new PortalError("No login exists for that email.", 404);
  if (user.role !== "client") throw new PortalError("Only a client login can be granted access.");
  if (Number(user.client_id) === clientId) throw new PortalError("That login already has access to this customer.");
  await sql`
    insert into user_client_access (user_id, client_id) values (${user.id}, ${clientId})
    on conflict (user_id, client_id) do nothing`;
  return { id: Number(user.id), email: String(user.email) };
}

/** Revokes a previously granted access -- never the login's primary client, which deleteUser handles. */
export async function revokeClientAccess(userId: number, clientId: number) {
  const sql = await db();
  await sql`delete from user_client_access where user_id = ${userId} and client_id = ${clientId}`;
}

/** Guards the customer-scoped credential routes against acting on a login that belongs to a different client. */
export async function requireUserInClient(userId: number, clientId: number) {
  const sql = await db();
  const [row] = await sql`select client_id from users where id = ${userId}`;
  if (!row || Number(row.client_id) !== clientId) throw new PortalError("That login doesn't belong to this customer.", 404);
}

/** Whether a login is this client's own (primary) login, just has extra granted access to it, or neither. */
export async function clientAccessKind(userId: number, clientId: number): Promise<"primary" | "granted" | null> {
  const sql = await db();
  const [row] = await sql`select client_id from users where id = ${userId}`;
  if (row && Number(row.client_id) === clientId) return "primary";
  const [grant] = await sql`select 1 from user_client_access where user_id = ${userId} and client_id = ${clientId}`;
  return grant ? "granted" : null;
}

export async function createUser(input: { email: string; name: string; role: Role; staffRole?: StaffRole; clientId: number | null }, actor: AuditActor) {
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new PortalError("Enter a valid email address.");
  if (input.role === "client" && !input.clientId) throw new PortalError("Choose which client this login belongs to.");
  const password = temporaryPassword();
  const sql = await db();
  try {
    await sql`
      insert into users (email, name, password_hash, role, staff_role, client_id, must_change_password)
      values (${email}, ${input.name}, ${await hashPassword(password)}, ${input.role}, ${input.role === "staff" ? (input.staffRole ?? "admin") : "admin"},
        ${input.role === "client" ? input.clientId : null}, true)`;
  } catch (error) {
    if ((error as { code?: string }).code === "23505") throw new PortalError(`${email} already has a login.`, 409);
    if ((error as { code?: string }).code === "23503") throw new PortalError("That client no longer exists.", 404);
    throw error;
  }
  if (input.role === "staff") {
    await recordAudit(actor, "user.create", `Created staff login ${email} (${input.staffRole ?? "admin"})`, { email });
  }
  return { email, password };
}

/** Changes a staff login's role (Admin / Sales Rep / Finance). No-op on a client login. */
export async function setUserStaffRole(id: number, staffRole: StaffRole, actor: AuditActor) {
  const sql = await db();
  const rows = await sql`update users set staff_role = ${staffRole} where id = ${id} and role = 'staff' returning id, email`;
  if (!rows.length) throw new PortalError("That login isn't a staff login.", 404);
  await recordAudit(actor, "user.role_change", `Changed ${String(rows[0].email)}'s role to ${staffRole}`, { userId: id, staffRole });
}

export async function renameUser(id: number, name: string) {
  if (!name.trim()) throw new PortalError("Give this login a name.");
  const sql = await db();
  const rows = await sql`update users set name = ${name.trim()} where id = ${id} returning id`;
  if (!rows.length) throw new PortalError("That login no longer exists.", 404);
}

/** Sets a new temporary password and signs the person out everywhere. */
export async function resetUserPassword(id: number, actor: AuditActor) {
  const password = temporaryPassword();
  const sql = await db();
  const [row] = await sql`
    update users set password_hash = ${await hashPassword(password)}, must_change_password = true,
      session_version = session_version + 1
    where id = ${id} returning email`;
  if (!row) throw new PortalError("That login no longer exists.", 404);
  await recordAudit(actor, "user.password_reset", `Reset ${String(row.email)}'s password`, { userId: id });
  return { email: String(row.email), password };
}

/** Turns 2FA off for a login that's lost its device and has no backup codes left -- an admin override, since the login itself can't prove who they are without either. */
export async function resetUserTotp(id: number, actor: AuditActor) {
  const sql = await db();
  const rows = await sql`update users set totp_secret = null, totp_enabled = false, totp_backup_codes = '[]' where id = ${id} returning email`;
  if (!rows.length) throw new PortalError("That login no longer exists.", 404);
  await recordAudit(actor, "user.totp_reset", `Reset ${String(rows[0].email)}'s two-factor authentication`, { userId: id });
}

export async function deleteUser(id: number, actingUserId: number, actor: AuditActor) {
  if (id === actingUserId) throw new PortalError("You can't remove your own login.");
  await ensureOwner();
  const sql = await db();
  let deletedEmail = "";
  await sql.begin(async (tx) => {
    const [row] = await tx`select email, role, is_owner from users where id = ${id} for update`;
    if (!row) return;
    if (row.is_owner) throw new PortalError("The account owner can't be removed.");
    if (row.role === "staff") {
      const [{ n }] = await tx`select count(*)::int as n from users where role = 'staff'`;
      if (n <= 1) throw new PortalError("Keep at least one staff login.");
    }
    await tx`delete from users where id = ${id}`;
    deletedEmail = String(row.email);
  });
  if (deletedEmail) await recordAudit(actor, "user.delete", `Removed login ${deletedEmail}`, { userId: id });
}
