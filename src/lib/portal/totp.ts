import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * TOTP (RFC 6238, built on HOTP/RFC 4226) for staff two-factor auth -- hand-rolled
 * rather than pulling in a library, since the algorithm itself is small and fixed
 * (HMAC-SHA1, 30s step, 6 digits) and this avoids trusting a third-party package
 * with the one piece of code that decides whether a login is who they say they are.
 */

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_SECONDS = 30;
const DIGITS = 6;

function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const idx = BASE32_ALPHABET.indexOf(char);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function sameString(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function hotp(key: Buffer, counter: number): string {
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const code =
    ((hmac[offset] & 0x7f) << 24) | ((hmac[offset + 1] & 0xff) << 16) | ((hmac[offset + 2] & 0xff) << 8) | (hmac[offset + 3] & 0xff);
  return String(code % 10 ** DIGITS).padStart(DIGITS, "0");
}

/** A fresh base32 secret for a new enrollment -- 160 bits, the standard TOTP secret length. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

/** Whether `code` matches `secret`'s TOTP at the current time, allowing one 30s step either way for clock drift. */
export function verifyTotp(secret: string, code: string, windowSteps = 1): boolean {
  const cleaned = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(cleaned)) return false;
  const key = base32Decode(secret);
  const counter = Math.floor(Date.now() / 1000 / STEP_SECONDS);
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    if (sameString(hotp(key, counter + delta), cleaned)) return true;
  }
  return false;
}

/** The otpauth:// URI an authenticator app's QR scanner reads to add this account. */
export function totpAuthUri(secret: string, email: string): string {
  const issuer = "Gotts Merch Portal";
  const label = encodeURIComponent(`${issuer}:${email}`);
  const params = new URLSearchParams({ secret, issuer, algorithm: "SHA1", digits: String(DIGITS), period: String(STEP_SECONDS) });
  return `otpauth://totp/${label}?${params.toString()}`;
}

/** Ten single-use recovery codes, shown once at enrollment -- only their hashes (see hashBackupCode) are ever stored. */
export function generateBackupCodes(count = 10): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = base32Encode(randomBytes(5)).slice(0, 8);
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4)}`);
  }
  return codes;
}

function normalizeBackupCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z2-7]/g, "");
}

export function hashBackupCode(code: string): string {
  return createHash("sha256").update(normalizeBackupCode(code)).digest("hex");
}

/** Finds and consumes a matching, not-yet-used backup code from a stored set, returning the remaining set (or null if none matched). */
export function consumeBackupCode(hashes: string[], code: string): string[] | null {
  const target = hashBackupCode(code);
  const index = hashes.findIndex((h) => sameString(h, target));
  if (index === -1) return null;
  return [...hashes.slice(0, index), ...hashes.slice(index + 1)];
}
