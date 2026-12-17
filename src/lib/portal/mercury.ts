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
  salesTaxPayable: "6SVCt2jYiuaG8McBcKpok8",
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

type MercuryExistingLine = { id: string; ledgerId: string };

async function retrieveMercuryLineEntries(entryId: string): Promise<MercuryExistingLine[]> {
  const result = (await mercuryFetch(`/books/journal-entry/${entryId}?expand=lineEntries`)) as {
    lineEntries: MercuryExistingLine[];
  };
  return result.lineEntries;
}

export type MercuryDesiredLine = MercuryLineEntry & { ledgerId: string };

/**
 * Brings an already-posted journal entry's line entries to match
 * `desiredLines` exactly, by ledger: creates a line for a ledger that has
 * none yet, updates the amount/description on one that already has a line,
 * and deletes a line whose desired amount is zero (or whose ledger isn't in
 * `desiredLines` at all). Used to correct an entry after the invoice it
 * covers changes -- including migrating an older two-line entry (posted
 * before tax got its own ledger) onto the current three-line shape, since
 * the missing Sales Tax Payable ledger is just created in place.
 */
export async function reconcileMercuryJournalEntry(entryId: string, desiredLines: MercuryDesiredLine[]): Promise<void> {
  const existing = await retrieveMercuryLineEntries(entryId);
  const existingByLedger = new Map(existing.map((le) => [le.ledgerId, le]));
  const desiredLedgers = new Set(desiredLines.filter((d) => d.amount !== 0).map((d) => d.ledgerId));

  const create: { amount: number; debitCredit: "debit" | "credit"; description: string; ledgerId: string }[] = [];
  const update: { id: string; amount: number; debitCredit: "debit" | "credit"; description: string }[] = [];
  const del = new Set<string>();

  for (const desired of desiredLines) {
    const match = existingByLedger.get(desired.ledgerId);
    if (desired.amount === 0) {
      if (match) del.add(match.id);
      continue;
    }
    if (match) {
      update.push({ id: match.id, amount: desired.amount, debitCredit: desired.debitCredit, description: desired.description });
    } else {
      create.push({ amount: desired.amount, debitCredit: desired.debitCredit, description: desired.description, ledgerId: desired.ledgerId });
    }
  }
  for (const le of existing) {
    if (!desiredLedgers.has(le.ledgerId)) del.add(le.id);
  }

  if (!create.length && !update.length && !del.size) return;

  await mercuryFetch("/books/journal-entries", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      updates: [
        {
          journalEntryId: entryId,
          lineEntryChanges: {
            create: create.length ? create : undefined,
            update: update.length ? update : undefined,
            delete: del.size ? [...del] : undefined,
          },
        },
      ],
    }),
  });
}

/** Deletes a journal entry outright, used when an invoice's payment entry needs to come off the books (e.g. it was un-marked paid). */
export async function deleteMercuryJournalEntry(entryId: string): Promise<void> {
  await mercuryFetch("/books/journal-entries", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ journalEntryIds: [entryId] }),
  });
}
