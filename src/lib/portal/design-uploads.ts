import { head } from "@vercel/blob";
import { db } from "./db";
import { visitorFolder } from "./design-visitors";
import { addFolderFile } from "./files";
import { PortalError } from "./http";

/**
 * The original image a shopper uploads into the designer tool, kept whether or
 * not they order. The browser sends it straight to file storage (it can be
 * bigger than a request to this site may be), then asks for it to be filed.
 */

export const UPLOAD_PREFIX = "designer-uploads/";
/** Copies that saved designs and orders point to. Never listed in the cabinet, so tidying folders can't break a design. */
export const ART_PREFIX = "designer-art/";
export const UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
export const UPLOAD_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml", "image/avif", "image/bmp"];
const UPLOADED_BY = "Customer upload";
/** Uploads per rolling 24 hours -- the designer is public, so it needs a ceiling. */
const LIMIT_PER_IP = 60;
const LIMIT_TOTAL = 400;

/** Counts an upload against the limits before permission to send it is given. */
export async function reserveUpload(visitorId: string, ip: string): Promise<void> {
  const sql = await db();
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('design_uploads'))`;
    const [n] = await tx`
      select count(*)::int as total, count(*) filter (where ip = ${ip})::int as address
      from design_uploads where created_at > now() - interval '24 hours'`;
    if (n.address >= LIMIT_PER_IP || n.total >= LIMIT_TOTAL) throw new PortalError("Too many uploads today.", 429);
    await tx`insert into design_uploads (visitor_id, ip) values (${visitorId}, ${ip})`;
  });
}

export async function fileUpload(input: { visitorId: string; email: string; url: string; name: string }): Promise<void> {
  // head() only answers for files in our own store, and reports what was really stored.
  const blob = await head(input.url).catch(() => null);
  if (!blob || !blob.pathname.startsWith(UPLOAD_PREFIX)) throw new PortalError("That upload wasn't found.", 404);
  const sql = await db();
  const [filed] = await sql`select id from folder_files where url = ${blob.url} limit 1`;
  if (filed) return;
  const folderId = await visitorFolder(input.visitorId, input.email, UPLOADED_BY);
  const name = input.name.replace(/[\u0000-\u001f/\\]+/g, " ").trim().slice(0, 120) || "image";
  await addFolderFile(folderId, { fileName: `Upload -- ${name}`, url: blob.url, contentType: blob.contentType, size: blob.size }, UPLOADED_BY);
}

/** The bytes of a design image stored by this site (see slim-design.ts); null for any other address. */
export async function fetchStoredArt(url: string): Promise<{ buffer: Buffer; contentType: string } | null> {
  const blob = await head(url).catch(() => null);
  if (!blob || !blob.pathname.startsWith(ART_PREFIX)) return null;
  const response = await fetch(blob.url);
  if (!response.ok) return null;
  return { buffer: Buffer.from(await response.arrayBuffer()), contentType: blob.contentType };
}
