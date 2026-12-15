import { del } from "@vercel/blob";

/**
 * Deletes blobs from storage, best-effort -- a failure (e.g. a transient
 * network error) is logged but never thrown, so it can't block the database
 * delete that already removed the record pointing at it.
 */
export async function deleteBlobs(urls: (string | null | undefined)[]): Promise<void> {
  const unique = [...new Set(urls.filter((u): u is string => Boolean(u)))];
  if (!unique.length) return;
  try {
    await del(unique);
  } catch (error) {
    console.error("Failed to delete blob(s) from storage:", unique, error);
  }
}
