import { NextResponse } from "next/server";
import { put } from "@vercel/blob";
import { createCustomerTaxExemption } from "@/lib/portal/tax-exemptions";
import { extractExemptionCertificate } from "@/lib/portal/exemption-ocr";
import { getExemptionRequestByToken, markExemptionRequestSubmitted } from "@/lib/portal/exemption-requests";
import { readUploadForm } from "@/lib/staged-upload";

type Params = { params: Promise<{ token: string }> };

const MAX_BYTES = 15 * 1024 * 1024;
const ALLOWED_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

/** Public, no login -- the request's existence (and its customer name/state) is all that's gated on knowing the token. */
export async function GET(request: Request, { params }: Params) {
  const { token } = await params;
  const req = await getExemptionRequestByToken(token);
  if (!req) return NextResponse.json({ ok: false, error: "This link isn't valid." }, { status: 404 });
  return NextResponse.json({ ok: true, request: req });
}

export async function POST(request: Request, { params }: Params) {
  const { token } = await params;
  try {
    const req = await getExemptionRequestByToken(token);
    if (!req) return NextResponse.json({ ok: false, error: "This link isn't valid." }, { status: 404 });
    if (req.status === "canceled") return NextResponse.json({ ok: false, error: "This request was canceled. Ask us to send a new one." }, { status: 410 });
    if (req.expired) return NextResponse.json({ ok: false, error: "This link has expired. Ask us to send a new one." }, { status: 410 });
    if (req.status === "submitted") return NextResponse.json({ ok: false, error: "A certificate was already submitted for this request." }, { status: 409 });

    const formData = await readUploadForm(request);
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json({ ok: false, error: "Choose a file to upload." }, { status: 422 });
    }
    const extension = ALLOWED_TYPES[file.type];
    if (!extension) return NextResponse.json({ ok: false, error: "Use a JPG, PNG, WEBP, or PDF for the certificate." }, { status: 422 });
    if (file.size > MAX_BYTES) return NextResponse.json({ ok: false, error: "File is too large (max 15MB)." }, { status: 422 });

    const buffer = Buffer.from(await file.arrayBuffer());
    const blob = await put(`tax-exemptions/${req.customerId}/${Date.now()}.${extension}`, buffer, {
      access: "public",
      contentType: file.type,
    });

    const extracted = await extractExemptionCertificate(buffer, file.type);

    const exemption = await createCustomerTaxExemption(
      req.customerId,
      {
        state: req.state,
        certificateType: extracted?.certificateType || "",
        certificateNumber: extracted?.certificateNumber || "",
        validFrom: extracted?.validFrom || null,
        validTo: extracted?.validTo || null,
        documentUrl: blob.url,
        documentName: file.name,
      },
      "Customer self-upload",
    );
    await markExemptionRequestSubmitted(req.id, exemption.id);

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[exemption-upload]", error);
    return NextResponse.json({ ok: false, error: "Something went wrong. Try again." }, { status: 500 });
  }
}
