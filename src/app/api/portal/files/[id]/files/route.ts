import { put } from "@vercel/blob";
import { addFolderFile } from "@/lib/portal/files";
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
    const blob = await put(`folder-files/${id}/${Date.now()}${extension ? `.${extension}` : ""}`, file, {
      access: "public",
      contentType,
    });

    const record = await addFolderFile(
      id,
      { fileName: file.name, url: blob.url, contentType, size: file.size },
      user.name || user.email,
    );
    return { file: record };
  });
}
