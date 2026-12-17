import { PortalError } from "./http";
import { proxyFetch } from "./quotaguard";

const BASE_URL = "https://api.mercury.com/api/v1";

/** Calls Mercury's API through the QuotaGuard static-IP proxy, using the bearer token Mercury's IP allowlist is bound to. */
export async function mercuryFetch(path: string, init: NonNullable<Parameters<typeof proxyFetch>[1]> = {}) {
  const token = process.env.MERCURY_API_TOKEN;
  if (!token) throw new PortalError("MERCURY_API_TOKEN isn't configured.", 500);
  const res = await proxyFetch(`${BASE_URL}${path}`, {
    ...init,
    headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new PortalError(`Mercury API error ${res.status}: ${body.slice(0, 300)}`, 502);
  }
  return res.json();
}

/** This business's Mercury Books ledger ids, picked by the owner (see the "Invoices & Ledger" -> Mercury sync conversation). */
export const MERCURY_LEDGERS = {
  accountsReceivable: "VqdoGdAokrZyjX1CMYesAu",
  salesRevenue: "5CUENnxzh2x6NE6CX68TFv",
  bankChecking1927: "79jBsdWCn8BH7XP3JkHyay",
} as const;

export type MercuryLineEntry = {
  amount: number;
  debitCredit: "debit" | "credit";
  description: string;
  ledgerId: string;
};

/**
 * Posts one journal entry to Mercury Books and returns its id. Mercury's
 * create endpoint only accepts a bulk array, so this wraps a single entry
 * in a one-item array -- posting one at a time (rather than batching many)
 * keeps the response unambiguous: there's no client-side correlation id on
 * a journal entry, so a bulk response could only be matched back to its
 * requests by array order, which isn't worth relying on for real postings.
 */
export async function postMercuryJournalEntry(entry: {
  datetime: string;
  description: string;
  lineEntries: MercuryLineEntry[];
}): Promise<string> {
  const result = (await mercuryFetch("/books/journal-entries", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify([entry]),
  })) as { journalEntries: { id: string }[] };
  const posted = result.journalEntries[0];
  if (!posted) throw new PortalError("Mercury didn't return the created journal entry.", 502);
  return posted.id;
}
