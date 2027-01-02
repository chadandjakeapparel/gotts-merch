import { del, head } from "@vercel/blob";
import { STAGED_FIELD } from "./upload-form";

/** request.formData(), with any file that was too big to send with the form (see upload-form.ts) put back in place. */
export async function readUploadForm(request: Request): Promise<FormData> {
  const form = await request.formData();
  const staged = form.getAll(STAGED_FIELD).slice(0, 2);
  form.delete(STAGED_FIELD);
  for (const entry of staged) {
    const { field, url, name } = JSON.parse(String(entry)) as { field: string; url: string; name: string };
    // head() only answers for files in our own store, and reports what was really stored.
    const blob = await head(url);
    if (!blob.pathname.startsWith("staging/")) throw new Error("Unexpected upload location.");
    const bytes = await (await fetch(blob.url)).arrayBuffer();
    form.append(field, new File([bytes], name, { type: blob.contentType }));
    // It's in memory now; the route stores its own copy under the right name.
    await del(blob.url).catch((error) => console.error("[staged-upload] couldn't clear", blob.url, error));
  }
  return form;
}
