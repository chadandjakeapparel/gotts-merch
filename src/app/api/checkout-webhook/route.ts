import { NextResponse } from "next/server";
import { getHelcimCardTransaction, verifyHelcimWebhookSignature } from "@/lib/portal/helcim";
import { markHelcimPaymentPaidByInvoiceTag } from "@/lib/portal/jobs";

export const maxDuration = 30;

/**
 * Helcim's webhook (named without "helcim" in the path -- their own
 * requirement for the delivery URL). This is a backup to the client-side
 * HelcimPay.js success handler on the invoice page, for the case where the
 * customer's tab closes right after paying before that call reaches us.
 * A cardTransaction event only carries the transaction id, so the full
 * record is fetched to get its invoiceNumber ("J<jobId>", set at
 * initialize time) and amount/status.
 */
export async function POST(request: Request) {
  const verifierToken = process.env.HELCIM_WEBHOOK_VERIFIER_TOKEN;
  if (!verifierToken) {
    console.error("[checkout webhook] HELCIM_WEBHOOK_VERIFIER_TOKEN isn't configured");
    return NextResponse.json({ ok: false, error: "Not configured." }, { status: 500 });
  }

  const rawBody = await request.text();
  if (!verifyHelcimWebhookSignature(request.headers, rawBody, verifierToken)) {
    return NextResponse.json({ ok: false, error: "Invalid signature." }, { status: 400 });
  }

  const event = JSON.parse(rawBody) as { id?: string; type?: string };
  if (event.type === "cardTransaction" && event.id) {
    try {
      const txn = await getHelcimCardTransaction(event.id);
      if (txn.status === "APPROVED" && typeof txn.invoiceNumber === "string") {
        await markHelcimPaymentPaidByInvoiceTag(txn.invoiceNumber, event.id);
      }
    } catch (error) {
      console.error("[checkout webhook]", error);
    }
  }

  return NextResponse.json({ ok: true });
}
