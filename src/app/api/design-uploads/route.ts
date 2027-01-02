import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { getUser } from "@/lib/portal/auth";
import { ART_PREFIX, fileUpload, reserveUpload, UPLOAD_MAX_BYTES, UPLOAD_PREFIX, UPLOAD_TYPES } from "@/lib/portal/design-uploads";
import { ensureVisitorId } from "@/lib/portal/design-visitors";
import { PortalError } from "@/lib/portal/http";
import { clientIp } from "@/lib/portal/rate-limit";

const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

/** Public: first hands out permission to send one image to storage, then files it (see design-uploads.ts). */
export async function POST(request: Request) {
  // Requiring JSON means another website can't fire this from a visitor's browser.
  if (!request.headers.get("content-type")?.startsWith("application/json")) return fail("Unsupported request.", 415);
  const body = (await request.json().catch(() => null)) as HandleUploadBody | { type: "file"; url?: unknown; name?: unknown } | null;
  if (!body) return fail("The request could not be read.", 400);

  try {
    const visitorId = await ensureVisitorId();
    if (body.type === "file") {
      const user = await getUser().catch(() => null);
      await fileUpload({ visitorId, email: user?.email ?? "", url: String(body.url ?? ""), name: String(body.name ?? "") });
      return NextResponse.json({ ok: true });
    }
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!pathname.startsWith(UPLOAD_PREFIX) && !pathname.startsWith(ART_PREFIX)) throw new PortalError("Unsupported upload.");
        await reserveUpload(visitorId, clientIp(request));
        return { allowedContentTypes: UPLOAD_TYPES, maximumSizeInBytes: UPLOAD_MAX_BYTES, addRandomSuffix: true };
      },
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof PortalError) return fail(error.message, error.status);
    console.error("[design-uploads]", error);
    return fail("Couldn't save that upload.", 500);
  }
}
