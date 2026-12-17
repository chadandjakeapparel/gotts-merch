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

/** This business's Mercury Books ledger ids, picked by the owner (see the "Invoices & Ledger" -> Mercury sync conversation). Accounts Receivable and the bank account aren't here -- Mercury manages both itself (AR through the invoice object below, the bank through its own live feed), so no code ever posts to them directly. */
export const MERCURY_LEDGERS = {
  salesRevenue: "5CUENnxzh2x6NE6CX68TFv",
  salesTaxPayable: "6SVCt2jYiuaG8McBcKpok8",
} as const;

type MercuryCustomer = { id: string; name: string; email: string };

async function listMercuryCustomersPage(startAfter?: string): Promise<{ customers: MercuryCustomer[]; nextPage?: string }> {
  const qs = new URLSearchParams({ limit: "1000" });
  if (startAfter) qs.set("start_after", startAfter);
  const result = (await mercuryFetch(`/ar/customers?${qs}`)) as { customers: MercuryCustomer[]; page?: { nextPage?: string } };
  return { customers: result.customers, nextPage: result.page?.nextPage };
}

/**
 * Finds the Mercury Invoicing customer matching this email (case-insensitive), or creates one if
 * none exists. There's no find-or-create endpoint, so this lists every customer first -- fine at
 * this business's scale, and far cheaper than risking a duplicate customer record in Mercury.
 */
export async function findOrCreateMercuryCustomer(name: string, email: string): Promise<string> {
  const target = email.trim().toLowerCase();
  let cursor: string | undefined;
  for (;;) {
    const { customers, nextPage } = await listMercuryCustomersPage(cursor);
    const match = customers.find((c) => c.email.toLowerCase() === target);
    if (match) return match.id;
    if (!nextPage) break;
    cursor = nextPage;
  }
  const created = (await mercuryFetch("/ar/customers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, email }),
  })) as MercuryCustomer;
  return created.id;
}

export type MercuryInvoiceLine = { ledgerId: string; description: string; amount: number };

/**
 * Creates a Mercury Books invoice (an Accounts Receivable record) -- the only API-supported way
 * to post to AR, since that ledger rejects raw journal entries. Mercury books the AR debit itself;
 * `lines` are just the credit side (Sales Revenue, Sales Tax Payable).
 */
export async function createMercuryInvoice(input: {
  referenceNumber: string;
  customer: string;
  effectiveDate: string;
  dueDate: string;
  lines: MercuryInvoiceLine[];
}): Promise<string> {
  const result = (await mercuryFetch("/books/invoices", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  })) as { id?: string; syncStatus?: string };
  if (!result.id) {
    throw new PortalError("Mercury accepted the invoice but hasn't finished syncing it yet -- try syncing again in a minute.", 502);
  }
  return result.id;
}

type MercuryExistingInvoiceLine = { id: string; ledgerId: string };

async function retrieveMercuryInvoiceLines(invoiceId: string): Promise<MercuryExistingInvoiceLine[]> {
  const result = (await mercuryFetch(`/books/invoice/${invoiceId}`)) as { lines: MercuryExistingInvoiceLine[] };
  return result.lines;
}

/**
 * Brings an already-posted invoice's lines to match `desiredLines` exactly, by ledger: creates a
 * line for a ledger that has none yet, updates the amount/description on one that already has a
 * line, and deletes a line whose desired amount is zero (or whose ledger isn't in `desiredLines`
 * at all). Used to correct an invoice after the job it covers changes.
 */
export async function reconcileMercuryInvoiceLines(invoiceId: string, desiredLines: MercuryInvoiceLine[]): Promise<void> {
  const existing = await retrieveMercuryInvoiceLines(invoiceId);
  const existingByLedger = new Map(existing.map((l) => [l.ledgerId, l]));
  const desiredLedgers = new Set(desiredLines.filter((d) => d.amount !== 0).map((d) => d.ledgerId));

  const create: MercuryInvoiceLine[] = [];
  const update: { id: string; amount: number; description: string }[] = [];
  const del = new Set<string>();

  for (const desired of desiredLines) {
    const match = existingByLedger.get(desired.ledgerId);
    if (desired.amount === 0) {
      if (match) del.add(match.id);
      continue;
    }
    if (match) {
      update.push({ id: match.id, amount: desired.amount, description: desired.description });
    } else {
      create.push(desired);
    }
  }
  for (const line of existing) {
    if (!desiredLedgers.has(line.ledgerId)) del.add(line.id);
  }

  if (!create.length && !update.length && !del.size) return;

  await mercuryFetch(`/books/invoice/${invoiceId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      lineChanges: {
        create: create.length ? create : undefined,
        update: update.length ? update : undefined,
        delete: del.size ? [...del] : undefined,
      },
    }),
  });
}
