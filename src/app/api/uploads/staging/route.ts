import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { getUser } from "@/lib/portal/auth";
import { reserveUpload } from "@/lib/portal/design-uploads";
import { getExemptionRequestByToken } from "@/lib/portal/exemption-requests";
import { PortalError } from "@/lib/portal/http";
import { clientIp } from "@/lib/portal/rate-limit";

const MB = 1024 * 1024;
const DOCUMENT_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

/**
 * Gives permission to put one large file in storage ahead of the form it
 * belongs to. The form's own route still does all of its usual checks.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as HandleUploadBody | null;
  if (!body) return NextResponse.json({ ok: false, error: "The request could not be read." }, { status: 400 });

  try {
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname, linkToken) => {
        if (!pathname.startsWith("staging/")) throw new PortalError("Unsupported upload.");
        const signedIn =
          Boolean(await getUser().catch(() => null)) ||
          verifySessionToken((await cookies()).get(SESSION_COOKIE)?.value);
        if (signedIn) return { maximumSizeInBytes: 15 * MB, addRandomSuffix: true };

        if (linkToken) {
          const link = await getExemptionRequestByToken(linkToken);
          if (!link || link.status !== "pending" || link.expired) throw new PortalError("This link isn't valid.", 403);
          return { maximumSizeInBytes: 15 * MB, allowedContentTypes: DOCUMENT_TYPES, addRandomSuffix: true };
        }

        // The public contact form's attachment: no sign-in, so it counts against the daily upload limits.
        await reserveUpload("contact-form", clientIp(request));
        return { maximumSizeInBytes: 8 * MB, allowedContentTypes: DOCUMENT_TYPES, addRandomSuffix: true };
      },
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof PortalError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[uploads/staging]", error);
    return NextResponse.json({ ok: false, error: "Couldn't upload that file." }, { status: 500 });
  }
}
