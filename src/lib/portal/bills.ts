import { deleteFolderFile, findOrCreateFolder, toFile } from "./files";
import { db } from "./db";
import { PortalError } from "./http";
import { mercurySendsForFiles } from "./mercury-bill-pay";
import type { Bill, FolderFile, MercuryBillSend } from "./types";

type Row = Record<string, unknown>;
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);
const num = (v: unknown) => Number(v) || 0;
const str = (v: unknown) => (v == null ? "" : String(v));

type BillableFile = FolderFile & { mercurySends: MercuryBillSend[] };

async function attachMercurySends(files: FolderFile[]): Promise<BillableFile[]> {
  const sends = await mercurySendsForFiles(files.map((f) => f.id));
  return files.map((f) => ({ ...f, mercurySends: sends.get(f.id) || [] }));
}

function toBill(r: Row, files: BillableFile[]): Bill {
  return {
    id: num(r.id),
    vendorId: r.vendor_id == null ? null : num(r.vendor_id),
    vendorName: str(r.vendor_name),
    jobId: r.job_id == null ? null : num(r.job_id),
    notes: str(r.notes),
    folderId: r.folder_id == null ? null : num(r.folder_id),
    files,
    createdBy: str(r.created_by),
    createdAt: iso(r.created_at) || "",
    updatedAt: iso(r.updated_at) || "",
  };
}

export async function listBills(): Promise<Bill[]> {
  const sql = await db();
  const bills = await sql`select * from bills order by created_at desc`;
  const folderIds = [...new Set(bills.map((r) => r.folder_id).filter((v) => v != null).map(Number))];
  const fileRows = folderIds.length ? await sql`select * from folder_files where folder_id in ${sql(folderIds)} order by created_at desc` : [];
  const billableFiles = await attachMercurySends(fileRows.map(toFile));
  const filesByFolder = new Map<number, BillableFile[]>();
  fileRows.forEach((f, i) => {
    const id = Number(f.folder_id);
    filesByFolder.set(id, [...(filesByFolder.get(id) || []), billableFiles[i]]);
  });
  return bills.map((r) => toBill(r, r.folder_id == null ? [] : filesByFolder.get(Number(r.folder_id)) || []));
}

export async function getBill(id: number): Promise<Bill | null> {
  const sql = await db();
  const [row] = await sql`select * from bills where id = ${id}`;
  if (!row) return null;
  const fileRows = row.folder_id == null ? [] : await sql`select * from folder_files where folder_id = ${row.folder_id} order by created_at desc`;
  const files = await attachMercurySends(fileRows.map(toFile));
  return toBill(row, files);
}

export type BillInput = {
  vendorId: number | null;
  vendorName: string;
  jobId: number | null;
  notes: string;
};

function asFkError(error: unknown) {
  if ((error as { code?: string }).code !== "23503") return error;
  return new PortalError("Choose a valid vendor and job.", 400);
}

function requireBill(input: BillInput) {
  if (!input.vendorName.trim() && !input.vendorId) throw new PortalError("Give this bill a vendor.");
}

export async function createBill(input: BillInput, createdBy: string): Promise<number> {
  requireBill(input);
  const sql = await db();
  try {
    const [row] = await sql`
      insert into bills (vendor_id, vendor_name, job_id, notes, created_by)
      values (${input.vendorId}, ${input.vendorName.trim()}, ${input.jobId}, ${input.notes}, ${createdBy})
      returning id`;
    return Number(row.id);
  } catch (error) {
    throw asFkError(error);
  }
}

export async function updateBill(id: number, input: BillInput): Promise<void> {
  requireBill(input);
  const sql = await db();
  try {
    const rows = await sql`
      update bills set
        vendor_id = ${input.vendorId}, vendor_name = ${input.vendorName.trim()}, job_id = ${input.jobId}, notes = ${input.notes},
        updated_at = now()
      where id = ${id} returning id`;
    if (!rows.length) throw new PortalError("That bill no longer exists.", 404);
  } catch (error) {
    throw asFkError(error);
  }
}

export async function deleteBill(id: number): Promise<void> {
  const sql = await db();
  await sql`delete from bills where id = ${id}`;
}

const BILL_ROOT_FOLDER_NAME = "Bills";

/** Lazily creates (only on a bill's first document upload) the Files folder its documents live in -- a shared "Bills" folder at the root, then a "Bill #<n> -- <vendor>" subfolder for this specific bill. */
export async function ensureBillFolder(id: number, createdBy: string): Promise<number> {
  const sql = await db();
  const [bill] = await sql`select folder_id, vendor_name from bills where id = ${id}`;
  if (!bill) throw new PortalError("That bill no longer exists.", 404);
  if (bill.folder_id != null) return Number(bill.folder_id);

  const rootId = await findOrCreateFolder(BILL_ROOT_FOLDER_NAME, null, createdBy);
  const folderId = await findOrCreateFolder(`Bill #${id}${bill.vendor_name ? ` -- ${str(bill.vendor_name)}` : ""}`, rootId, createdBy);
  await sql`update bills set folder_id = ${folderId} where id = ${id}`;
  return folderId;
}

/** Resolves a bill's own folder, then deletes the file from it -- so staff can't delete a file via a bill id that isn't actually that file's folder. */
export async function deleteBillFile(id: number, fileId: number): Promise<void> {
  const sql = await db();
  const [bill] = await sql`select folder_id from bills where id = ${id}`;
  if (!bill || bill.folder_id == null) return;
  await deleteFolderFile(Number(bill.folder_id), fileId);
}

/** Confirms fileId actually belongs to this bill's folder before anything sends it anywhere. */
export async function requireBillFile(id: number, fileId: number): Promise<FolderFile> {
  const sql = await db();
  const [bill] = await sql`select folder_id from bills where id = ${id}`;
  if (!bill || bill.folder_id == null) throw new PortalError("That file no longer exists.", 404);
  const [file] = await sql`select * from folder_files where id = ${fileId} and folder_id = ${bill.folder_id}`;
  if (!file) throw new PortalError("That file no longer exists.", 404);
  return toFile(file);
}
