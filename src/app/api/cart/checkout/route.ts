import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { AI_VISITOR_COOKIE, claimLogos } from "@/lib/portal/ai-logos";
import { createCheckoutSession, type CartItemInput, type CheckoutCustomerInput } from "@/lib/portal/designer-cart";
import { PortalError } from "@/lib/portal/http";

function text(value: unknown, max = 200) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function toCartItem(raw: unknown): CartItemInput | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const productId = text(r.productId, 40);
  const colorId = text(r.colorId, 40);
  if (!productId || !colorId) return null;
  if (!r.design || typeof r.design !== "object") return null;
  if (!r.quantities || typeof r.quantities !== "object") return null;
  return {
    productId,
    colorId,
    design: r.design as CartItemInput["design"],
    quantities: r.quantities as Record<string, number>,
    rushId: text(r.rushId, 40) || null,
  };
}

/**
 * Public (not staff-gated): a visitor's own cart, checked out with their own
 * card -- same model as /api/designer-saved-designs. Creates a PayPal order
 * for the cart's server-recomputed total; the client then submits a card
 * payment against that order id via PayPal's Card Fields SDK and calls
 * /api/cart/capture once that succeeds.
 */
export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "The request could not be read." }, { status: 400 });
  }

  const rawItems = Array.isArray(body.items) ? body.items : [];
  const items = rawItems.map(toCartItem).filter((i): i is CartItemInput => i !== null);
  if (items.length !== rawItems.length || !items.length) {
    return NextResponse.json({ ok: false, error: "Your cart looks invalid. Refresh and try again." }, { status: 400 });
  }

  const c = (body.customer && typeof body.customer === "object" ? body.customer : {}) as Record<string, unknown>;
  const customer: CheckoutCustomerInput = {
    name: text(c.name, 200),
    email: text(c.email, 200),
    phone: text(c.phone, 40),
    shippingName: text(c.shippingName, 200),
    shippingLine1: text(c.shippingLine1, 300),
    shippingLine2: text(c.shippingLine2, 300),
    shippingCity: text(c.shippingCity, 120),
    shippingState: text(c.shippingState, 120),
    shippingZip: text(c.shippingZip, 60),
    shippingCountry: text(c.shippingCountry, 2) || "US",
    billingName: text(c.billingName, 200),
    billingLine1: text(c.billingLine1, 300),
    billingLine2: text(c.billingLine2, 300),
    billingCity: text(c.billingCity, 120),
    billingState: text(c.billingState, 120),
    billingZip: text(c.billingZip, 60),
    billingCountry: text(c.billingCountry, 2) || "US",
  };

  try {
    const { orderId, totalCents } = await createCheckoutSession(items, customer);
    try {
      await claimLogos((await cookies()).get(AI_VISITOR_COOKIE)?.value ?? "", customer.email);
    } catch (error) {
      console.error("[cart checkout] couldn't file the AI logos under this email", error);
    }
    return NextResponse.json({ ok: true, orderId, totalCents });
  } catch (error) {
    if (error instanceof PortalError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    console.error("[cart checkout]", error);
    return NextResponse.json({ ok: false, error: "Something went wrong starting checkout. Try again." }, { status: 500 });
  }
}
