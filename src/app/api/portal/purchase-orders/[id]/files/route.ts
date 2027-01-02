import { put } from "@vercel/blob";
import { addFolderFile } from "@/lib/portal/files";
import { handle, int, PortalError } from "@/lib/portal/http";
import { ensurePurchaseOrderFolder } from "@/lib/portal/purchase-orders";
import { safeContentType } from "@/lib/portal/upload";
import { readUploadForm } from "@/lib/staged-upload";

type Params = { params: Promise<{ id: string }> };

const MAX_BYTES = 15 * 1024 * 1024;

/** Keeps the original file's extension (if it has one) for the blob's storage path; uploads aren't restricted by type. */
function extensionOf(file: File): string {
  const match = /\.([a-zA-Z0-9]+)$/.exec(file.name);
  return match ? match[1].toLowerCase() : "";
}

/** Uploading a PO's first document lazily creates its "Purchase Order / PO #GM<n>" folder under Files -- every file lives there, not in a separate table, so it's the same file whether opened from the PO card or from Files. */
export async function POST(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "purchase-orders" }, async ({ user }) => {
    const id = int((await params).id);
    const formData = await readUploadForm(request);
    const file = formData.get("file");
    if (!(file instanceof File)) throw new PortalError("No file provided");

    if (file.size > MAX_BYTES) throw new PortalError("File is too large (max 15MB)", 422);

    const uploadedBy = user.name || user.email;
    const folderId = await ensurePurchaseOrderFolder(id, uploadedBy);

    const extension = extensionOf(file);
    const contentType = safeContentType(extension);
    const blob = await put(`folder-files/${folderId}/${Date.now()}${extension ? `.${extension}` : ""}`, file, {
      access: "public",
      contentType,
    });

    const record = await addFolderFile(
      folderId,
      { fileName: file.name, url: blob.url, contentType, size: file.size },
      uploadedBy,
    );
    return { file: record };
  });
}
