import { NextResponse } from "next/server";
import { getUser } from "@/lib/portal/auth";
import { PROOF_KINDS, saveProofs, type ProofKind } from "@/lib/portal/design-proofs";
import { claimDesigns, ensureVisitorId } from "@/lib/portal/design-visitors";
import { PortalError } from "@/lib/portal/http";
import { clientIp } from "@/lib/portal/rate-limit";

const MAX_BYTES = 1024 * 1024;

const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

/** Public: the designer tool files a picture of what the shopper has made (see design-proofs.ts). */
export async function POST(request: Request) {
  // Another website can post a form from a visitor's browser, so check where this one came from.
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host")) return fail("Unsupported request.", 403);

  const form = await request.formData().catch(() => null);
  if (!form) return fail("The request could not be read.", 400);
  const text = (name: string) => String(form.get(name) ?? "").slice(0, 200);

  const kind = text("kind") as ProofKind;
  const key = text("key");
  if (!(kind in PROOF_KINDS) || (kind !== "draft" && !/^[a-zA-Z0-9-]{8,64}$/.test(key))) return fail("Bad request.", 400);

  const images: { sideId: string; data: Buffer }[] = [];
  for (const [name, value] of form.entries()) {
    if (!name.startsWith("side:") || typeof value === "string" || value.size > MAX_BYTES) continue;
    const data = Buffer.from(await value.arrayBuffer());
    if (data[0] !== 0xff || data[1] !== 0xd8) continue; // JPEG only
    images.push({ sideId: name.slice(5), data });
    if (images.length >= 8) break;
  }
  if (!images.length) return fail("No proof attached.", 400);

  try {
    const visitorId = await ensureVisitorId();
    const user = await getUser().catch(() => null);
    const email = user?.email ?? "";
    // "Save" hands over the shopper's email along with the proof.
    if (!email && text("email")) await claimDesigns(visitorId, text("email"));
    await saveProofs({
      visitorId,
      ip: clientIp(request),
      email,
      kind,
      key,
      productId: text("productId"),
      colorId: text("colorId"),
      images,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof PortalError) return fail(error.message, error.status);
    console.error("[design-proofs]", error);
    return fail("Couldn't save the proof.", 500);
  }
}
