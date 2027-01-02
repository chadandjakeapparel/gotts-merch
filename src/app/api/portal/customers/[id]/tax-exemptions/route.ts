import { put } from "@vercel/blob";
import { createCustomerTaxExemption, listCustomerTaxExemptions } from "@/lib/portal/tax-exemptions";
import { handle, int, PortalError } from "@/lib/portal/http";
import { readUploadForm } from "@/lib/staged-upload";

type Params = { params: Promise<{ id: string }> };

const MAX_BYTES = 15 * 1024 * 1024;
const ALLOWED_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

function dateOrNull(value: FormDataEntryValue | null): string | null {
  const v = typeof value === "string" ? value.trim() : "";
  return v || null;
}

export async function GET(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "customers" }, async () => ({
    exemptions: await listCustomerTaxExemptions(int((await params).id)),
  }));
}

/** Multipart so an exemption claim and its certificate upload happen in one request -- the file is optional (staff can log a claim first and attach the certificate later). */
export async function POST(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "customers" }, async ({ user }) => {
    const customerId = int((await params).id);
    const formData = await readUploadForm(request);
    const file = formData.get("file");

    let documentUrl = "";
    let documentName = "";
    if (file instanceof File && file.size > 0) {
      const extension = ALLOWED_TYPES[file.type];
      if (!extension) throw new PortalError("Use a JPG, PNG, WEBP, or PDF for the certificate.", 422);
      if (file.size > MAX_BYTES) throw new PortalError("File is too large (max 15MB).", 422);
      const blob = await put(`tax-exemptions/${customerId}/${Date.now()}.${extension}`, file, {
        access: "public",
        contentType: file.type,
      });
      documentUrl = blob.url;
      documentName = file.name;
    }

    const exemption = await createCustomerTaxExemption(
      customerId,
      {
        state: String(formData.get("state") || ""),
        certificateType: String(formData.get("certificateType") || ""),
        certificateNumber: String(formData.get("certificateNumber") || ""),
        validFrom: dateOrNull(formData.get("validFrom")),
        validTo: dateOrNull(formData.get("validTo")),
        documentUrl,
        documentName,
      },
      user.name || user.email,
    );
    return { exemption };
  });
}
