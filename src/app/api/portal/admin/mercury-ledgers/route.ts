import { handle } from "@/lib/portal/http";
import { mercuryFetch } from "@/lib/portal/mercury";

/** Looks up the Mercury Books instance(s) and chart of accounts, so staff can identify the ledger IDs for Accounts Receivable, Revenue, and Bank before wiring up journal-entry posting. */
export async function GET(request: Request) {
  return handle(request, { adminOnly: true }, async () => {
    const instances = await mercuryFetch("/books/instances");
    const ledgers: Record<string, unknown>[] = [];
    let pageToken: string | undefined;
    do {
      const page = (await mercuryFetch(`/books/ledgers${pageToken ? `?pageToken=${encodeURIComponent(pageToken)}` : ""}`)) as {
        ledgers?: Record<string, unknown>[];
        nextPageToken?: string;
      };
      ledgers.push(...(page.ledgers ?? []));
      pageToken = page.nextPageToken;
    } while (pageToken);
    return { instances, ledgers };
  });
}
