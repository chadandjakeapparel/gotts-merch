import { head } from "@vercel/blob";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { handle, int, PortalError } from "@/lib/portal/http";
import { FOLDER_FILE_MAX_BYTES, recordFolderUpload } from "@/lib/portal/folder-upload";
import { safeContentType } from "@/lib/portal/upload";

type Params = { params: Promise<{ id: string }> };
type Body = HandleUploadBody | { type: "file"; url?: unknown; name?: unknown };

/**
 * For files too big to send through this site (hosting caps a request at
 * about 4.5 MB): first hands the browser permission to send one file straight
 * to storage, then records it. Small files use the route one level up.
 */
export async function POST(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "files" }, async ({ user }) => {
    const id = int((await params).id);
    const body = (await request.json()) as Body;
    const prefix = `folder-files/${id}/`;

    if (body.type === "file") {
      // head() only answers for files in our own store, and reports what was really stored.
      const blob = await head(String(body.url ?? "")).catch(() => null);
      if (!blob || !blob.pathname.startsWith(prefix)) throw new PortalError("That upload wasn't found.", 404);
      return recordFolderUpload(
        id,
        { fileName: String(body.name ?? "file"), url: blob.url, contentType: blob.contentType, size: blob.size },
        user.name || user.email,
        async () => Buffer.from(await (await fetch(blob.url)).arrayBuffer()),
      );
    }

    return handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!pathname.startsWith(prefix)) throw new PortalError("Unsupported upload.");
        const extension = /\.([a-zA-Z0-9]+)$/.exec(pathname)?.[1] ?? "";
        return {
          allowedContentTypes: [safeContentType(extension)],
          maximumSizeInBytes: FOLDER_FILE_MAX_BYTES,
          addRandomSuffix: true,
        };
      },
    });
  });
}
