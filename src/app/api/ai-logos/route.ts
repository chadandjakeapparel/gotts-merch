import { NextResponse } from "next/server";
import { createLogos, listLogoSets } from "@/lib/portal/ai-logos";
import { getUser } from "@/lib/portal/auth";
import { ensureVisitorId, readVisitorId } from "@/lib/portal/design-visitors";
import { PortalError } from "@/lib/portal/http";
import { clientIp } from "@/lib/portal/rate-limit";

export const maxDuration = 300;

const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

export async function GET() {
  try {
    const visitorId = await readVisitorId();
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
  const body = (await request.json().catch(() => null)) as { prompt?: unknown; editId?: unknown } | null;
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim().slice(0, 300) : "";
  const editId = Number.isInteger(body?.editId) && Number(body?.editId) > 0 ? Number(body?.editId) : undefined;
  if (prompt.length < 3) return fail(editId ? "Say what should change." : "Describe the logo you want.", 400);

  const visitorId = await ensureVisitorId();

  try {
    const user = await getUser().catch(() => null);
    const set = await createLogos({
      visitorId,
      ip: clientIp(request),
      prompt,
      editId,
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
