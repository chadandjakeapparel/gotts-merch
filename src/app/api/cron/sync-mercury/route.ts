import { syncInvoicesToMercury } from "@/lib/portal/invoices";

// Mirrors the manual sync route's budget -- posting several entries one at a time can run long.
export const maxDuration = 60;

/**
 * Scheduled Mercury sync, meant to be hit every few hours by an external
 * scheduler (this project's Vercel plan doesn't support a sub-daily native
 * Cron Job) so new or changed invoices keep landing in Mercury Books without
 * anyone having to click "Sync to Mercury." Authenticated by CRON_SECRET
 * rather than a staff session, since the caller isn't a logged-in browser.
 * One call is one batch (same default as the manual sync) -- plenty for a
 * few hours' worth of invoices; a bigger backlog just finishes over a
 * couple of runs, which is fine for a background job.
 */
export async function GET(request: Request) {
  const expected = process.env.CRON_SECRET;
  if (!expected || request.headers.get("authorization") !== `Bearer ${expected}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  const result = await syncInvoicesToMercury();
  return Response.json(result);
}
