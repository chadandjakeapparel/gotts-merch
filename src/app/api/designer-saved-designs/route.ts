import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { AI_VISITOR_COOKIE, claimLogos } from "@/lib/portal/ai-logos";
import { getUser } from "@/lib/portal/auth";
import { getCustomersForClientIds } from "@/lib/portal/customers";
import { listAllDesignerProducts } from "@/lib/portal/designer-catalog-db";
import { emailDesignerSaveLink, saveDesignerDesign } from "@/lib/portal/designer-saved-designs";

function text(value: unknown, max = 200) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/**
 * Public (not staff-gated): any visitor on /product_design_tool can save
 * their own in-progress design here. The only "auth" is the random token
 * this hands back -- same model as the invoice-link tokens elsewhere in the
 * portal. Rate limiting isn't in scope here; a bad actor can at worst fill
 * this table with junk rows, which costs nothing and isn't visible to
 * anyone but staff reviewing /portal/admin/saved-designs.
 */
export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "The request could not be read." }, { status: 400 });
  }

  const email = text(body.email, 200);
  if (!email) return NextResponse.json({ ok: false, error: "An email is required to save." }, { status: 400 });

  const productId = text(body.productId, 40);
  const colorId = text(body.colorId, 40);
  if (!(await listAllDesignerProducts()).some((p) => p.id === productId)) {
    return NextResponse.json({ ok: false, error: "Unknown product." }, { status: 400 });
  }

  const design = body.design;
  const quantities = body.quantities;
  if (!design || typeof design !== "object" || !quantities || typeof quantities !== "object") {
    return NextResponse.json({ ok: false, error: "Missing design." }, { status: 400 });
  }
  const priceCents = Number(body.priceCents);

  // If a client is signed in to the portal while saving, link the save to their
  // account automatically, so it shows up in their My Designs page -- same-origin
  // cookie, so this works even though the designer tool itself is public/anonymous.
  let customerId: number | null = null;
  try {
    const user = await getUser();
    if (user && user.role === "client" && user.clientIds.length) {
      const customers = await getCustomersForClientIds(user.clientIds);
      customerId = customers[0]?.id ?? null;
    }
  } catch (error) {
    console.error("[designer-saved-designs] session lookup failed", error);
  }

  try {
    const { token } = await saveDesignerDesign({
      token: text(body.token, 60) || undefined,
      email,
      name: text(body.name, 120),
      productId,
      colorId,
      design: design as never,
      quantities: quantities as Record<string, number>,
      rushId: text(body.rushId, 40) || null,
      priceCents: Number.isFinite(priceCents) ? priceCents : 0,
      customerId,
    });

    try {
      await claimLogos((await cookies()).get(AI_VISITOR_COOKIE)?.value ?? "", email);
    } catch (error) {
      console.error("[designer-saved-designs] couldn't file the AI logos under this email", error);
    }

    const origin = new URL(request.url).origin;
    const link = `${origin}/design/${token}`;
    let emailed = true;
    try {
      await emailDesignerSaveLink(email, link);
    } catch (error) {
      emailed = false;
      console.error("[designer-saved-designs] email failed", error);
    }

    return NextResponse.json({ ok: true, token, link, emailed });
  } catch (error) {
    console.error("[designer-saved-designs]", error);
    return NextResponse.json(
      { ok: false, error: "Something went wrong saving that. Try again." },
      { status: 500 },
    );
  }
}
