import { put } from "@vercel/blob";
import {
  deleteCustomerTaxExemption,
  unverifyCustomerTaxExemption,
  updateCustomerTaxExemption,
  verifyCustomerTaxExemption,
} from "@/lib/portal/tax-exemptions";
import { handle, int, PortalError } from "@/lib/portal/http";
import { readUploadForm } from "@/lib/staged-upload";

type Params = { params: Promise<{ id: string; exemptionId: string }> };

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

/** Multipart, same as creating one -- action "verify"/"unverify" ignores the other fields; anything else edits the claim, optionally replacing its certificate file. */
export async function PATCH(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "customers" }, async ({ user }) => {
    const { id, exemptionId } = await params;
    const customerId = int(id);
    const exId = int(exemptionId);
    const formData = await readUploadForm(request);
    const action = String(formData.get("action") || "edit");

    if (action === "verify") return { exemption: await verifyCustomerTaxExemption(customerId, exId, user.name || user.email) };
    if (action === "unverify") return { exemption: await unverifyCustomerTaxExemption(customerId, exId) };

    const file = formData.get("file");
    let documentUrl: string | undefined;
    let documentName: string | undefined;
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

    const exemption = await updateCustomerTaxExemption(customerId, exId, {
      state: String(formData.get("state") || ""),
      certificateType: String(formData.get("certificateType") || ""),
      certificateNumber: String(formData.get("certificateNumber") || ""),
      validFrom: dateOrNull(formData.get("validFrom")),
      validTo: dateOrNull(formData.get("validTo")),
      documentUrl,
      documentName,
    });
    return { exemption };
  });
}

export async function DELETE(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "customers" }, async () => {
    const { id, exemptionId } = await params;
    await deleteCustomerTaxExemption(int(id), int(exemptionId));
    return {};
  });
}
