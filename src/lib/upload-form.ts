import { upload } from "@vercel/blob/client";

/**
 * Hosting refuses any request over about 4.5 MB. Before a form with a big file
 * is sent, this puts the file straight into storage and leaves a pointer in
 * its place; the server (staged-upload.ts) swaps the file back in. Smaller
 * forms go through untouched.
 */

const DIRECT_OVER = 4 * 1024 * 1024;
const MAX_BYTES = 15 * 1024 * 1024;

export const STAGED_FIELD = "__staged";

/** `linkToken` is for public upload links (an exemption certificate request), which have no sign-in to go by. */
export async function fitForm(form: FormData, linkToken = ""): Promise<FormData> {
  const fitted = new FormData();
  for (const [field, value] of form.entries()) {
    if (!(value instanceof File) || value.size <= DIRECT_OVER) {
      fitted.append(field, value);
      continue;
    }
    if (value.size > MAX_BYTES) throw new Error("File is too large (max 15MB).");
    const safeName = value.name.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(-60) || "file";
    let url: string;
    try {
      ({ url } = await upload(`staging/${safeName}`, value, {
        access: "public",
        handleUploadUrl: "/api/uploads/staging",
        clientPayload: linkToken,
        contentType: value.type || "application/octet-stream",
      }));
    } catch (error) {
      console.error("Couldn't upload the file", error);
      throw new Error("That file couldn't be uploaded. Try a smaller one.");
    }
    fitted.append(STAGED_FIELD, JSON.stringify({ field, url, name: value.name }));
  }
  return fitted;
}
