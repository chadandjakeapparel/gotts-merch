import { NextResponse } from "next/server";
import { verifyMfaAndLogin } from "@/lib/portal/auth";
import { loginCooldown, recordLoginFailure, recordLoginSuccess } from "@/lib/portal/rate-limit";

/** Redeems a login challenge from /api/portal/login with a 6-digit app code (or an unused backup code). Throttled per-challenge, not per-IP, so it tracks the one login being signed into rather than a whole office's shared address. */
export async function POST(request: Request) {
  let challenge = "";
  let code = "";
  try {
    const body = (await request.json()) as { challenge?: unknown; code?: unknown };
    challenge = typeof body.challenge === "string" ? body.challenge.slice(0, 300) : "";
    code = typeof body.code === "string" ? body.code.slice(0, 20) : "";
  } catch {}

  if (!challenge) return NextResponse.json({ ok: false, error: "Your sign-in attempt expired. Start over." }, { status: 401 });

  // Keyed by the login the challenge claims to be for (not the challenge token itself, which is
  // fresh every time someone re-enters their password) -- so repeatedly signing back in can't be
  // used to reset the attempt counter and brute-force the code indefinitely.
  const key = `mfa:${challenge.split(".")[1] || "unknown"}`;
  const wait = await loginCooldown(key);
  if (wait > 0) {
    return NextResponse.json(
      { ok: false, error: `Too many attempts. Try again in about ${wait} minute${wait === 1 ? "" : "s"}.` },
      { status: 429 },
    );
  }

  try {
    const result = code ? await verifyMfaAndLogin(challenge, code) : { ok: false as const, reason: "invalid_code" as const };
    if (!result.ok) {
      await recordLoginFailure(key);
      await new Promise((resolve) => setTimeout(resolve, 700));
      return NextResponse.json(
        { ok: false, error: result.reason === "expired" ? "Your sign-in attempt expired. Start over." : "That code didn't match. Try again." },
        { status: 401 },
      );
    }
    await recordLoginSuccess(key);
    return NextResponse.json({ ok: true, role: result.role, mustChangePassword: result.mustChangePassword });
  } catch (error) {
    console.error("[portal]", error);
    return NextResponse.json({ ok: false, error: "Sign-in failed. Try again." }, { status: 500 });
  }
}
