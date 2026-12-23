import { NextResponse } from "next/server";
import { captureCheckoutSession } from "@/lib/portal/designer-cart";
import { PortalError } from "@/lib/portal/http";

/**
 * Public (not staff-gated): called by the client right after PayPal's Card
 * Fields SDK reports a successful card submission for an order this same
 * visitor's browser created via /api/cart/checkout. Capturing the funds and
 * creating the Job both happen here, server-side -- the client only ever
 * gets back a jobId to show a confirmation page with.
 */
export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "The request could not be read." }, { status: 400 });
  }

  const orderId = typeof body.orderId === "string" ? body.orderId.trim().slice(0, 60) : "";
  if (!orderId) return NextResponse.json({ ok: false, error: "Missing order id." }, { status: 400 });

  try {
    const origin = new URL(request.url).origin;
    const { jobId } = await captureCheckoutSession(orderId, origin);
    return NextResponse.json({ ok: true, jobId });
  } catch (error) {
    if (error instanceof PortalError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    console.error("[cart capture]", error);
    return NextResponse.json({ ok: false, error: "Something went wrong finishing your payment. Try again." }, { status: 500 });
  }
}
