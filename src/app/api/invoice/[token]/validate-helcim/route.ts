import { NextResponse } from "next/server";
import { PortalError } from "@/lib/portal/http";
import { getJobByInvoiceToken, validateAndMarkHelcimPayment } from "@/lib/portal/jobs";

type Params = { params: Promise<{ token: string }> };

/**
 * Called by the invoice page once the HelcimPay.js modal posts a SUCCESS
 * message. `rawResponse` must be the untouched eventMessage string so the
 * hash check isn't broken by re-serializing it -- see verifyHelcimTransaction.
 */
export async function POST(request: Request, { params }: Params) {
  try {
    const { token } = await params;
    const job = await getJobByInvoiceToken(token);
    if (!job) throw new PortalError("This invoice link isn't valid.", 404);

    const body = (await request.json().catch(() => ({}))) as { checkoutToken?: unknown; rawResponse?: unknown };
    if (typeof body.checkoutToken !== "string" || typeof body.rawResponse !== "string") {
      throw new PortalError("The request could not be read.");
    }

    const paid = await validateAndMarkHelcimPayment(body.checkoutToken, body.rawResponse);
    if (!paid) throw new PortalError("We couldn't confirm that payment. Refresh and try again.", 400);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof PortalError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("[invoice validate-helcim]", error);
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
}
