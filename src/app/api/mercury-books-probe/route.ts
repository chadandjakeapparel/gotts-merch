import { NextResponse } from "next/server";
import { mercuryFetch } from "@/lib/portal/mercury";

/**
 * Temporary, read-only (and safe no-op POST) probe to discover the real shape of Mercury's
 * Books API for accounts-payable (bills/journal entries) before building the Bills -> Mercury
 * Books integration -- their docs block automated fetches, so this hits a few candidate
 * endpoints directly and reports back what each returns. The POSTs send an empty body
 * specifically to trigger a validation error (listing required fields) without creating
 * anything real. Remove once that integration ships.
 */
const GET_CANDIDATES = [
  "/books/source-accounts",
  "/books/journal-entries",
  "/books/journal-entry/TmeADuU1Tss4THdJ5foeMj",
  "/books/bills",
  "/books/vendors",
];

const POST_PROBES: { path: string; body: unknown }[] = [
  { path: "/books/bills", body: {} },
  { path: "/books/journal-entries", body: {} },
];

export async function GET(request: Request) {
  const key = request.headers.get("x-probe-key");
  if (!key || key !== process.env.MERCURY_BOOKS_PROBE_KEY) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }
  const results: Record<string, unknown> = {};
  for (const path of GET_CANDIDATES) {
    try {
      results[path] = { ok: true, data: await mercuryFetch(path) };
    } catch (err) {
      results[path] = { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
  for (const { path, body } of POST_PROBES) {
    try {
      results[`POST ${path}`] = {
        ok: true,
        data: await mercuryFetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      };
    } catch (err) {
      results[`POST ${path}`] = { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
  return NextResponse.json({ ok: true, results });
}
