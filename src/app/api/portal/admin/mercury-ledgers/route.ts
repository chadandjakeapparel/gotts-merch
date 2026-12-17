import { handle } from "@/lib/portal/http";
import { mercuryFetch } from "@/lib/portal/mercury";

/** Looks up the Mercury Books instance(s) and chart of accounts, so staff can identify the ledger IDs for Accounts Receivable, Revenue, and Bank before wiring up journal-entry posting. */
export async function GET(request: Request) {
  return handle(request, { adminOnly: true }, async () => {
    const [instances, ledgers] = await Promise.all([mercuryFetch("/books/instances"), mercuryFetch("/books/ledgers")]);
    return { instances, ledgers };
  });
}
