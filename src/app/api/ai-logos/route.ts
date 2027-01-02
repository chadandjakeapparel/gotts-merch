import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { AI_VISITOR_COOKIE, createLogos, listLogoSets, newVisitorId } from "@/lib/portal/ai-logos";
import { getUser } from "@/lib/portal/auth";
import { PortalError } from "@/lib/portal/http";
import { clientIp } from "@/lib/portal/rate-limit";

export const maxDuration = 300;

const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

export async function GET() {
  try {
    const visitorId = (await cookies()).get(AI_VISITOR_COOKIE)?.value;
    return NextResponse.json({ ok: true, sets: visitorId ? await listLogoSets(visitorId) : [] });
  } catch (error) {
    console.error("[ai-logos]", error);
    return fail("Couldn't load your earlier ideas.", 500);
  }
}

/** Public, like the rest of the designer tool -- spending is held back by the daily limits in ai-logos.ts. */
export async function POST(request: Request) {
  // Requiring JSON means another website can't fire this from a visitor's browser.
  if (!request.headers.get("content-type")?.startsWith("application/json")) return fail("Unsupported request.", 415);
  const body = (await request.json().catch(() => null)) as { prompt?: unknown } | null;
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim().slice(0, 300) : "";
  if (prompt.length < 3) return fail("Describe the logo you want.", 400);

  const jar = await cookies();
  const existing = jar.get(AI_VISITOR_COOKIE)?.value ?? "";
  const visitorId = /^[a-f0-9]{32}$/.test(existing) ? existing : newVisitorId();
  jar.set(AI_VISITOR_COOKIE, visitorId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 730,
  });

  try {
    const user = await getUser().catch(() => null);
    const set = await createLogos({
      visitorId,
      ip: clientIp(request),
      prompt,
      email: user?.email ?? "",
      staff: user?.role === "staff",
    });
    return NextResponse.json({ ok: true, set });
  } catch (error) {
    if (error instanceof PortalError) return fail(error.message, error.status);
    console.error("[ai-logos]", error);
    return fail("We couldn't create your logos just now. Please try again.", 500);
  }
}
