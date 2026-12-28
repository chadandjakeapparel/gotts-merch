import { NextResponse } from "next/server";
import { mercuryFetch } from "@/lib/portal/mercury";

/**
 * Temporary, read-only probe to discover the real shape of Mercury's Books API for
 * accounts-payable (bills/journal entries) before building the Bills -> Mercury Books
 * integration -- their docs block automated fetches, so this hits a few candidate GET
 * endpoints directly and reports back what each returns. Remove once that integration ships.
 */
const CANDIDATES = [
  "/books/accounts",
  "/books/ledger-accounts",
  "/books/source-accounts",
  "/books/journal-entries",
  "/books/bills",
  "/books/vendors",
];

export async function GET(request: Request) {
  const key = request.headers.get("x-probe-key");
  if (!key || key !== process.env.MERCURY_BOOKS_PROBE_KEY) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }
  const results: Record<string, unknown> = {};
  for (const path of CANDIDATES) {
    try {
      results[path] = { ok: true, data: await mercuryFetch(path) };
    } catch (err) {
      results[path] = { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
  return NextResponse.json({ ok: true, results });
}
