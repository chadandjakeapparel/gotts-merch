import { recordAudit } from "@/lib/portal/audit";
import { syncBillsToMercury } from "@/lib/portal/bills";
import { syncInvoicesToMercury } from "@/lib/portal/invoices";

// Mirrors the manual sync routes' budget -- posting several entries one at a time can run long.
export const maxDuration = 60;

/**
 * Scheduled Mercury sync, meant to be hit every few hours by an external
 * scheduler (this project's Vercel plan doesn't support a sub-daily native
 * Cron Job) so new or changed invoices and bills keep landing in Mercury
 * Books without anyone having to click "Sync to Mercury." Authenticated by
 * CRON_SECRET rather than a staff session, since the caller isn't a
 * logged-in browser. One call is one batch per ledger (same default as the
 * manual syncs) -- plenty for a few hours' worth; a bigger backlog just
 * finishes over a couple of runs, which is fine for a background job.
 */
export async function GET(request: Request) {
  const expected = process.env.CRON_SECRET;
  if (!expected || request.headers.get("authorization") !== `Bearer ${expected}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  const [invoices, bills] = await Promise.all([syncInvoicesToMercury(), syncBillsToMercury()]);
  if (invoices.posted || invoices.errors.length) {
    await recordAudit("system (cron)", "mercury.sync_invoices", `Posted ${invoices.posted} invoice(s) to Mercury Books${invoices.errors.length ? `, ${invoices.errors.length} error(s)` : ""}`, invoices);
  }
  if (bills.posted || bills.errors.length) {
    await recordAudit("system (cron)", "mercury.sync_bills", `Posted ${bills.posted} bill(s) to Mercury Books${bills.errors.length ? `, ${bills.errors.length} error(s)` : ""}`, bills);
  }
  return Response.json({ invoices, bills });
}
