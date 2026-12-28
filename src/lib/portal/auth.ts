import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { recordAudit } from "./audit";
import { db } from "./db";
import { consumeBackupCode, generateBackupCodes, generateTotpSecret, hashBackupCode, totpAuthUri, verifyTotp } from "./totp";

const scrypt = promisify(scryptCb) as (password: string, salt: Buffer, keylen: number, options: object) => Promise<Buffer>;

export type Role = "staff" | "client";
export type StaffRole = "admin" | "sales_rep" | "finance";

export type SessionUser = {
  id: number;
  email: string;
  name: string;
  role: Role;
  /** Null for a client login; only meaningful when role is "staff". */
  staffRole: StaffRole | null;
  /** The default/primary client for a client login; null for staff. */
  clientId: number | null;
  /** Every client this login can access -- clientId plus any granted via user_client_access. Empty for staff. */
  clientIds: number[];
  mustChangePassword: boolean;
  /** Whether two-factor (TOTP) is turned on -- only ever true for a staff login. */
  totpEnabled: boolean;
};

export const SESSION_COOKIE = "cj_portal";
const SESSION_DAYS = 30;
export const MIN_PASSWORD = 10;

// ---------- passwords ----------

const SCRYPT = { N: 16384, r: 8, p: 1 };

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [scheme, n, r, p, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const actual = await scrypt(password, Buffer.from(salt, "base64"), expected.length, { N: Number(n), r: Number(r), p: Number(p) });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function passwordProblem(password: string) {
  if (password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (password.length > 200) return "That password is too long.";
  return "";
}

/** A readable temporary password, e.g. "maple-river-4821". */
export function temporaryPassword() {
  const words = ["maple", "river", "cotton", "harbor", "canvas", "denim", "meadow", "copper", "linen", "summit", "willow", "amber", "cedar", "indigo", "marble", "orchard"];
  const pick = () => words[randomBytes(1)[0] % words.length];
  return `${pick()}-${pick()}-${1000 + (randomBytes(2).readUInt16BE(0) % 9000)}`;
}

// ---------- session cookie ----------

function secret() {
  const value = process.env.PORTAL_SESSION_SECRET;
  if (!value || value.length < 16) {
    throw new Error("PORTAL_SESSION_SECRET must be set to at least 16 characters.");
  }
  return value;
}

const encoder = new TextEncoder();

async function sign(payload: string) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Buffer.from(await crypto.subtle.sign("HMAC", key, encoder.encode(payload))).toString("base64url");
}

function sameString(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function startSession(userId: number, sessionVersion: number) {
  const expires = Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000;
  const payload = `${userId}.${sessionVersion}.${expires}`;
  (await cookies()).set(SESSION_COOKIE, `${payload}.${await sign(payload)}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: new Date(expires),
  });
}

export async function endSession() {
  (await cookies()).delete(SESSION_COOKIE);
}

// ---------- two-factor (TOTP) login challenge ----------

const MFA_CHALLENGE_MINUTES = 5;

/** A short-lived signed token naming which login a 2FA code is being entered for -- never a substitute for the session cookie itself, since starting a real session still requires a valid code against it. */
async function signMfaChallenge(userId: number, sessionVersion: number) {
  const expires = Date.now() + MFA_CHALLENGE_MINUTES * 60 * 1000;
  const payload = `mfa.${userId}.${sessionVersion}.${expires}`;
  return `${payload}.${await sign(payload)}`;
}

async function readMfaChallenge(token: string): Promise<{ userId: number; sessionVersion: number } | null> {
  const parts = token.split(".");
  if (parts.length !== 5 || parts[0] !== "mfa") return null;
  const [, id, version, expires, signature] = parts;
  if (!id || !version || !expires || !signature || !(Number(expires) > Date.now())) return null;
  if (!sameString(signature, await sign(`mfa.${id}.${version}.${expires}`))) return null;
  return { userId: Number(id), sessionVersion: Number(version) };
}

/** The signed-in user, or null. Changing a password ends that user's other sessions. */
export async function getUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const [id, version, expires, signature] = token.split(".");
  if (!id || !version || !expires || !signature || !(Number(expires) > Date.now())) return null;
  if (!sameString(signature, await sign(`${id}.${version}.${expires}`))) return null;
  const sql = await db();
  const [row] = await sql`select * from users where id = ${Number(id)} and session_version = ${Number(version)}`;
  if (!row) return null;
  let clientIds: number[] = [];
  if (row.role === "client") {
    const granted = await sql`select client_id from user_client_access where user_id = ${row.id}`;
    clientIds = [...new Set([Number(row.client_id), ...granted.map((g) => Number(g.client_id))])];
  }
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    staffRole: row.role === "staff" ? (row.staff_role as StaffRole) : null,
    clientId: row.client_id,
    clientIds,
    mustChangePassword: row.must_change_password,
    totpEnabled: Boolean(row.totp_enabled),
  };
}

export type LoginResult =
  | { status: "ok"; role: Role; mustChangePassword: boolean }
  | { status: "mfa_required"; challenge: string };

/**
 * Checks an email and password. The very first staff account is created from
 * PORTAL_ADMIN_EMAIL / PORTAL_ADMIN_PASSWORD the first time someone signs in
 * with them; after that those variables are ignored. A staff login with
 * two-factor turned on doesn't get a session yet -- it gets a challenge
 * token, redeemed by verifyMfaAndLogin once they enter a code.
 */
export async function login(email: string, password: string): Promise<LoginResult | null> {
  const sql = await db();
  const normalized = email.trim().toLowerCase();
  let [row] = await sql`select * from users where lower(email) = ${normalized}`;

  if (!row) {
    const adminEmail = process.env.PORTAL_ADMIN_EMAIL?.trim().toLowerCase();
    const adminPassword = process.env.PORTAL_ADMIN_PASSWORD;
    if (adminEmail && adminPassword && normalized === adminEmail && sameString(password, adminPassword)) {
      const [{ n }] = await sql`select count(*)::int as n from users where role = 'staff'`;
      if (n === 0) {
        [row] = await sql`
          insert into users (email, name, password_hash, role)
          values (${normalized}, 'Admin', ${await hashPassword(password)}, 'staff')
          returning *`;
      }
    }
  }

  if (!row || !(await verifyPassword(password, row.password_hash))) return null;

  if (row.role === "staff" && row.totp_enabled) {
    return { status: "mfa_required", challenge: await signMfaChallenge(row.id, row.session_version) };
  }

  await sql`update users set last_login_at = now() where id = ${row.id}`;
  await startSession(row.id, row.session_version);
  return { status: "ok", role: row.role as Role, mustChangePassword: Boolean(row.must_change_password) };
}

export type MfaVerifyResult = { ok: true; role: Role; mustChangePassword: boolean } | { ok: false; reason: "expired" | "invalid_code" };

/** Redeems a login's 2FA challenge with a 6-digit app code or an unused backup code, then starts the real session. */
export async function verifyMfaAndLogin(challenge: string, code: string): Promise<MfaVerifyResult> {
  const parsed = await readMfaChallenge(challenge);
  if (!parsed) return { ok: false, reason: "expired" };

  const sql = await db();
  const [row] = await sql`select * from users where id = ${parsed.userId} and session_version = ${parsed.sessionVersion}`;
  if (!row || row.role !== "staff" || !row.totp_enabled || !row.totp_secret) return { ok: false, reason: "expired" };

  const cleaned = code.trim();
  let backupCodesRemaining: string[] | null = null;
  const isValidTotp = verifyTotp(row.totp_secret, cleaned);
  if (!isValidTotp) {
    backupCodesRemaining = consumeBackupCode((row.totp_backup_codes as string[]) || [], cleaned);
    if (!backupCodesRemaining) return { ok: false, reason: "invalid_code" };
  }

  if (backupCodesRemaining) await sql`update users set totp_backup_codes = ${JSON.stringify(backupCodesRemaining)} where id = ${row.id}`;
  await sql`update users set last_login_at = now() where id = ${row.id}`;
  await startSession(row.id, row.session_version);
  return { ok: true, role: row.role as Role, mustChangePassword: Boolean(row.must_change_password) };
}

export async function changeOwnPassword(user: SessionUser, current: string, next: string) {
  const sql = await db();
  const [row] = await sql`select * from users where id = ${user.id}`;
  if (!row || !(await verifyPassword(current, row.password_hash))) return "Your current password isn't right.";
  const problem = passwordProblem(next);
  if (problem) return problem;
  if (current === next) return "Choose a password different from the current one.";
  const [updated] = await sql`
    update users set password_hash = ${await hashPassword(next)}, must_change_password = false,
      session_version = session_version + 1
    where id = ${user.id} returning session_version`;
  await startSession(user.id, updated.session_version);
  return "";
}

// ---------- two-factor (TOTP) enrollment, staff only ----------

/** Starts (or restarts) enrollment -- writes a fresh secret but leaves totp_enabled false until confirmTotpSetup proves it with a real code. */
export async function startTotpSetup(user: SessionUser): Promise<{ secret: string; otpauthUri: string }> {
  const secret = generateTotpSecret();
  const sql = await db();
  await sql`update users set totp_secret = ${secret}, totp_enabled = false, totp_backup_codes = '[]' where id = ${user.id}`;
  return { secret, otpauthUri: totpAuthUri(secret, user.email) };
}

export type TotpConfirmResult = { ok: true; backupCodes: string[] } | { ok: false; error: string };

/** Confirms enrollment with one real code from the app, turns 2FA on, and mints this login's one and only set of backup codes. */
export async function confirmTotpSetup(user: SessionUser, code: string): Promise<TotpConfirmResult> {
  const sql = await db();
  const [row] = await sql`select totp_secret from users where id = ${user.id}`;
  if (!row?.totp_secret) return { ok: false, error: "Start setup again before confirming a code." };
  if (!verifyTotp(row.totp_secret, code)) return { ok: false, error: "That code didn't match. Check the current code in your app and try again." };
  const backupCodes = generateBackupCodes();
  await sql`update users set totp_enabled = true, totp_backup_codes = ${JSON.stringify(backupCodes.map(hashBackupCode))} where id = ${user.id}`;
  await recordAudit(user, "user.totp_enable", `${user.email} turned on two-factor authentication`, { userId: user.id });
  return { ok: true, backupCodes };
}

/** Turns 2FA off for this login -- requires the current password, same bar as changing it. */
export async function disableTotp(user: SessionUser, password: string): Promise<string> {
  const sql = await db();
  const [row] = await sql`select password_hash from users where id = ${user.id}`;
  if (!row || !(await verifyPassword(password, row.password_hash))) return "Your password isn't right.";
  await sql`update users set totp_secret = null, totp_enabled = false, totp_backup_codes = '[]' where id = ${user.id}`;
  await recordAudit(user, "user.totp_disable", `${user.email} turned off two-factor authentication`, { userId: user.id });
  return "";
}

export type BackupCodesResult = { ok: true; backupCodes: string[] } | { ok: false; error: string };

/** Invalidates every existing backup code and mints a fresh set -- e.g. after using one, or just losing track of how many are left. */
export async function regenerateBackupCodes(user: SessionUser, password: string): Promise<BackupCodesResult> {
  const sql = await db();
  const [row] = await sql`select password_hash, totp_enabled from users where id = ${user.id}`;
  if (!row || !(await verifyPassword(password, row.password_hash))) return { ok: false, error: "Your password isn't right." };
  if (!row.totp_enabled) return { ok: false, error: "Two-factor isn't turned on for this login." };
  const backupCodes = generateBackupCodes();
  await sql`update users set totp_backup_codes = ${JSON.stringify(backupCodes.map(hashBackupCode))} where id = ${user.id}`;
  return { ok: true, backupCodes };
}
