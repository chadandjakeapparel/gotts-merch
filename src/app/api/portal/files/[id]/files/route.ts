import { put } from "@vercel/blob";
import { isDesignerPhotoType, matchProductPhotoName, setDesignerProductImage } from "@/lib/portal/designer-products";
import { addFolderFile, getFolderProductId } from "@/lib/portal/files";
import { handle, int, PortalError } from "@/lib/portal/http";
import { safeContentType } from "@/lib/portal/upload";

type Params = { params: Promise<{ id: string }> };

const MAX_BYTES = 15 * 1024 * 1024;

/** Keeps the original file's extension (if it has one) for the blob's storage path; uploads aren't restricted by type. */
function extensionOf(file: File): string {
  const match = /\.([a-zA-Z0-9]+)$/.exec(file.name);
  return match ? match[1].toLowerCase() : "";
}

export async function POST(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "files" }, async ({ user }) => {
    const id = int((await params).id);
    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) throw new PortalError("No file provided");
    if (file.size > MAX_BYTES) throw new PortalError("File is too large (max 15MB)", 422);

    const extension = extensionOf(file);
    const contentType = safeContentType(extension);
    const uploadedBy = user.name || user.email;

    // Dropped straight into a designer product's folder, named to match one
    // of its own sides/colors -- links up with the designer tool exactly
    // like the admin Designer Products upload control, instead of just
    // becoming an ordinary file.
    const productId = await getFolderProductId(id);
    const matched =
      productId && isDesignerPhotoType(contentType) ? await matchProductPhotoName(productId, file.name) : null;

    const blob = await put(`folder-files/${id}/${Date.now()}${extension ? `.${extension}` : ""}`, file, {
      access: "public",
      contentType,
    });

    if (matched) {
      const { file: record } = await setDesignerProductImage(
        productId,
        matched.sideId,
        matched.colorId,
        blob.url,
        file.size,
        uploadedBy,
      );
      return { file: record };
    }

    const record = await addFolderFile(id, { fileName: file.name, url: blob.url, contentType, size: file.size }, uploadedBy);
    const note = productId
      ? "Saved, but the name didn't match one of this product's sides/colors, so it won't show up in the designer tool."
      : undefined;
    return { file: record, note };
  });
}
