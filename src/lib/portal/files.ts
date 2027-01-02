import { hashPassword, verifyPassword } from "./auth";
import { deleteBlobs } from "./blob";
import { db } from "./db";
import { PortalError } from "./http";
import type { FileFolder, FolderFeedback, FolderFile, FolderPathEntry } from "./types";

type Row = Record<string, unknown>;

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);
const num = (v: unknown) => Number(v) || 0;
const str = (v: unknown) => (v == null ? "" : String(v));

export function toFile(r: Row): FolderFile {
  return {
    id: num(r.id),
    fileName: str(r.file_name),
    url: str(r.url),
    contentType: str(r.content_type),
    size: num(r.size),
    uploadedBy: str(r.uploaded_by),
    createdAt: iso(r.created_at) || "",
  };
}

function toFeedback(r: Row): FolderFeedback {
  return {
    id: num(r.id),
    name: str(r.name),
    email: str(r.email),
    message: str(r.message),
    createdAt: iso(r.created_at) || "",
  };
}

function toFolder(r: Row, files: FolderFile[], feedback: FolderFeedback[]): FileFolder {
  return {
    id: num(r.id),
    name: str(r.name),
    parentFolderId: r.parent_folder_id == null ? null : num(r.parent_folder_id),
    subfolderCount: num(r.subfolder_count),
    shareToken: str(r.share_token),
    shareTitle: str(r.share_title),
    shareExternally: Boolean(r.share_externally),
    hasSharePassword: Boolean(str(r.share_password_hash)),
    sharePassword: str(r.share_password),
    createdBy: str(r.created_by),
    createdAt: iso(r.created_at) || "",
    updatedAt: iso(r.updated_at) || "",
    files,
    feedback,
  };
}

/** Lowercase letters, numbers and hyphens only -- keeps the share link readable and URL-safe. */
export function normalizeSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** Picks a unique starting slug for a new folder, derived from its name. */
export async function uniqueSlug(sql: Awaited<ReturnType<typeof db>>, name: string): Promise<string> {
  const base = normalizeSlug(name) || "folder";
  let candidate = base;
  for (let suffix = 2; ; suffix++) {
    const [row] = await sql`select id from file_folders where share_token = ${candidate}`;
    if (!row) return candidate;
    candidate = `${base}-${suffix}`;
  }
}

/** Folders directly inside `parentId` (or the root folders, when null), each with its subfolder count. */
export async function listFolders(parentId: number | null): Promise<FileFolder[]> {
  const sql = await db();
  const [folders, files] = await Promise.all([
    parentId == null
      ? sql`
          select f.*, (select count(*)::int from file_folders c where c.parent_folder_id = f.id) as subfolder_count
          from file_folders f where f.parent_folder_id is null order by f.name asc`
      : sql`
          select f.*, (select count(*)::int from file_folders c where c.parent_folder_id = f.id) as subfolder_count
          from file_folders f where f.parent_folder_id = ${parentId} order by f.name asc`,
    sql`select * from folder_files order by created_at desc`,
  ]);
  const byFolder = new Map<number, FolderFile[]>();
  for (const r of files) {
    const id = num(r.folder_id);
    byFolder.set(id, [...(byFolder.get(id) || []), toFile(r)]);
  }
  // Feedback isn't shown on the folder list/table, so it's not worth fetching here.
  return folders.map((r) => toFolder(r, byFolder.get(num(r.id)) || [], []));
}

export async function getFolder(id: number): Promise<FileFolder | null> {
  const sql = await db();
  const [[row], files, feedback] = await Promise.all([
    sql`
      select f.*, (select count(*)::int from file_folders c where c.parent_folder_id = f.id) as subfolder_count
      from file_folders f where f.id = ${id}`,
    sql`select * from folder_files where folder_id = ${id} order by created_at desc`,
    sql`select * from folder_feedback where folder_id = ${id} order by created_at desc`,
  ]);
  if (!row) return null;
  return toFolder(row, files.map(toFile), feedback.map(toFeedback));
}

/** The folder's ancestry, root-first, ending with the folder itself -- for breadcrumb navigation. */
export async function getFolderPath(id: number): Promise<FolderPathEntry[]> {
  const sql = await db();
  const path: FolderPathEntry[] = [];
  let currentId: number | null = id;
  while (currentId != null) {
    const [row] = (await sql`select id, name, parent_folder_id from file_folders where id = ${currentId}`) as Row[];
    if (!row) break;
    path.unshift({ id: num(row.id), name: str(row.name) });
    currentId = row.parent_folder_id == null ? null : num(row.parent_folder_id);
  }
  return path;
}

/** The master folder for documents saved through the rest of the portal, and the record folders that live in it. */
export const PORTAL_DOCS_FOLDER = "Portal Documents";
export const PORTAL_DOCS_RECORD_FOLDERS = ["Bills", "Customer Docs", "Job Files", "Purchase Order Docs", "Submitted Art"];

/** Finds the folder named `name` directly under `parentFolderId` (or in "Portal Documents" when null), creating it if it doesn't exist yet. Used to lazily set up a shared root folder + one subfolder per record (purchase orders, online-order submitted art, etc.). */
export async function findOrCreateFolder(name: string, parentFolderId: number | null, createdBy: string): Promise<number> {
  const sql = await db();
  // Shared record folders ("Submitted Art", "Job Files", ...) live inside "Portal Documents" -- see file-cabinets.ts.
  let parentId = parentFolderId;
  if (parentId == null) {
    const [docs] = await sql`select id from file_folders where name = ${PORTAL_DOCS_FOLDER} and parent_folder_id is null`;
    parentId = docs ? Number(docs.id) : null;
  }
  // Oldest first, so the original wins if a same-named folder was ever duplicated.
  const [existing] =
    parentId == null
      ? await sql`select id from file_folders where name = ${name} and parent_folder_id is null order by id limit 1`
      : await sql`select id from file_folders where name = ${name} and parent_folder_id = ${parentId} order by id limit 1`;
  if (existing) return Number(existing.id);
  return createFolder(name, createdBy, parentId);
}

/** The product this folder is dedicated to, if it's one of the per-product folders inside the "Product Designer" cabinet -- empty for every ordinary folder. Lets a file dropped straight into it (named to match the product's own naming convention) link up with the designer tool -- see designer-products.ts's matchProductPhotoName. */
export async function getFolderProductId(id: number): Promise<string> {
  const sql = await db();
  const [row] = await sql`select product_id from file_folders where id = ${id}`;
  return row ? str(row.product_id) : "";
}

export async function createFolder(name: string, createdBy: string, parentFolderId: number | null): Promise<number> {
  if (!name.trim()) throw new PortalError("Give the folder a name.");
  const sql = await db();
  if (parentFolderId != null) {
    const [parent] = await sql`select id from file_folders where id = ${parentFolderId}`;
    if (!parent) throw new PortalError("That parent folder no longer exists.", 404);
  }
  const slug = await uniqueSlug(sql, name);
  const [row] = await sql`
    insert into file_folders (name, parent_folder_id, share_token, created_by)
    values (${name}, ${parentFolderId}, ${slug}, ${createdBy})
    returning id`;
  return Number(row.id);
}

export async function renameFolder(id: number, name: string) {
  if (!name.trim()) throw new PortalError("Give the folder a name.");
  const sql = await db();
  const rows = await sql`update file_folders set name = ${name}, updated_at = now() where id = ${id} returning id`;
  if (!rows.length) throw new PortalError("That folder no longer exists.", 404);
}

/** Deleting a folder cascades (in the database) to every subfolder and their files, so every file's blob under this folder's tree is collected and deleted too. */
export async function deleteFolder(id: number) {
  const sql = await db();
  const files = await sql`
    with recursive descendants as (
      select id from file_folders where id = ${id}
      union all
      select f.id from file_folders f join descendants d on f.parent_folder_id = d.id
    )
    select url from folder_files where folder_id in (select id from descendants)`;
  await sql`delete from file_folders where id = ${id}`;
  await deleteBlobs(files.map((r) => str(r.url)));
}

export type FolderSharingInput = {
  shareExternally: boolean;
  /** Leave blank to keep the current password when one is already set. */
  password: string;
  /** The folder's custom link slug (the part after /files/). */
  shareToken: string;
  /** Shown as the page title on the share page; falls back to the folder name when blank. */
  shareTitle: string;
};

export async function setFolderSharing(id: number, input: FolderSharingInput) {
  const sql = await db();
  const [existing] = await sql`select share_password_hash from file_folders where id = ${id}`;
  if (!existing) throw new PortalError("That folder no longer exists.", 404);
  const hasPassword = Boolean(str(existing.share_password_hash));
  if (input.shareExternally && !input.password.trim() && !hasPassword) {
    throw new PortalError("Set a password before sharing this folder externally.");
  }

  const slug = normalizeSlug(input.shareToken);
  if (!slug) throw new PortalError("Give this folder's link a few letters or numbers.");
  const [conflict] = await sql`select id from file_folders where share_token = ${slug} and id <> ${id}`;
  if (conflict) throw new PortalError("That link is already taken -- try a different one.");

  const newPassword = input.password.trim() || null;
  const passwordHash = newPassword ? await hashPassword(newPassword) : null;
  await sql`
    update file_folders set
      share_externally = ${input.shareExternally},
      share_password_hash = coalesce(${passwordHash}, share_password_hash),
      share_password = coalesce(${newPassword}, share_password),
      share_token = ${slug},
      share_title = ${input.shareTitle},
      updated_at = now()
    where id = ${id}`;
}

export type FolderFileInput = {
  fileName: string;
  url: string;
  contentType: string;
  size: number;
};

export async function addFolderFile(folderId: number, input: FolderFileInput, uploadedBy: string): Promise<FolderFile> {
  const sql = await db();
  const rows = await sql`select id from file_folders where id = ${folderId}`;
  if (!rows.length) throw new PortalError("That folder no longer exists.", 404);
  const [row] = await sql`
    insert into folder_files (folder_id, file_name, url, content_type, size, uploaded_by)
    values (${folderId}, ${input.fileName}, ${input.url}, ${input.contentType}, ${input.size}, ${uploadedBy})
    returning *`;
  await sql`update file_folders set updated_at = now() where id = ${folderId}`;
  return toFile(row);
}

export async function renameFolderFile(folderId: number, fileId: number, fileName: string) {
  if (!fileName.trim()) throw new PortalError("Give the file a name.");
  const sql = await db();
  const rows = await sql`
    update folder_files set file_name = ${fileName} where id = ${fileId} and folder_id = ${folderId} returning id`;
  if (!rows.length) throw new PortalError("That file no longer exists.", 404);
}

export async function deleteFolderFile(folderId: number, fileId: number) {
  const sql = await db();
  const [file] = await sql`delete from folder_files where id = ${fileId} and folder_id = ${folderId} returning url`;
  if (file) await deleteBlobs([str(file.url)]);
}

/** For the public share page: checks the password and, if it matches, returns the folder's files. */
export async function unlockSharedFolder(token: string, password: string): Promise<FileFolder | null> {
  if (!token || !password) return null;
  const sql = await db();
  const [row] = await sql`select * from file_folders where share_token = ${token}`;
  if (!row || !row.share_externally || !str(row.share_password_hash)) return null;
  if (!(await verifyPassword(password, str(row.share_password_hash)))) return null;
  const files = await sql`select * from folder_files where folder_id = ${row.id} order by created_at desc`;
  // Feedback is staff-only -- never surfaced back through the public share page.
  return toFolder(row, files.map(toFile), []);
}

export type FolderFeedbackInput = { name: string; email: string; message: string };

/** For the public share page: leaves feedback on a shared, externally-visible folder. */
export async function addFolderFeedback(token: string, input: FolderFeedbackInput): Promise<void> {
  if (!input.message.trim()) throw new PortalError("Write a message before sending.");
  const sql = await db();
  const [row] = await sql`select id from file_folders where share_token = ${token} and share_externally`;
  if (!row) throw new PortalError("That shared folder no longer exists.", 404);
  await sql`
    insert into folder_feedback (folder_id, name, email, message)
    values (${row.id}, ${input.name}, ${input.email}, ${input.message})`;
}
