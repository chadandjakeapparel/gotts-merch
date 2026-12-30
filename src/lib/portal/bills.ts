import { deleteFolderFile, findOrCreateFolder, toFile } from "./files";
import { db } from "./db";
import { PortalError } from "./http";
import { createMercuryBill, listMercuryExpenseLedgers, updateMercuryBill } from "./mercury";
import { mercurySendsForFiles } from "./mercury-bill-pay";
import type { Bill, BillPaidMethod, FolderFile, MercuryBillSend } from "./types";

type Row = Record<string, unknown>;
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);
const dateOnly = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : "");
const num = (v: unknown) => Number(v) || 0;
const str = (v: unknown) => (v == null ? "" : String(v));
/** Dollar-amount comparison tolerant of floating-point noise, same tolerance invoices.ts uses for its own Mercury-sync check. */
const amountsEqual = (a: number, b: number) => Math.abs(a - b) < 0.005;
const BILL_PAID_METHODS: BillPaidMethod[] = ["mercury_card", "other"];

type BillableFile = FolderFile & { mercurySends: MercuryBillSend[] };

async function attachMercurySends(files: FolderFile[]): Promise<BillableFile[]> {
  const sends = await mercurySendsForFiles(files.map((f) => f.id));
  return files.map((f) => ({ ...f, mercurySends: sends.get(f.id) || [] }));
}

/** Whether the posted Mercury bill (if any) still matches this bill's current amount/ledger. */
function billIsSynced(r: Row): boolean {
  if (!r.mercury_bill_id) return false;
  if (r.mercury_bill_amount == null || !r.mercury_bill_ledger_id) return false;
  return amountsEqual(num(r.mercury_bill_amount), num(r.amount)) && str(r.mercury_bill_ledger_id) === str(r.ledger_id);
}

function toBill(r: Row, files: BillableFile[]): Bill {
  return {
    id: num(r.id),
    vendorId: r.vendor_id == null ? null : num(r.vendor_id),
    vendorName: str(r.vendor_name),
    jobId: r.job_id == null ? null : num(r.job_id),
    notes: str(r.notes),
    amount: num(r.amount),
    ledgerId: str(r.ledger_id),
    ledgerName: str(r.ledger_name),
    referenceNumber: str(r.reference_number),
    issuedDate: dateOnly(r.issued_date),
    dueDate: dateOnly(r.due_date),
    mercurySynced: billIsSynced(r),
    paid: Boolean(r.paid),
    paidAt: iso(r.paid_at) || "",
    paidMethod: BILL_PAID_METHODS.includes(r.paid_method as BillPaidMethod) ? (r.paid_method as BillPaidMethod) : null,
    paidNote: str(r.paid_note),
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
  amount: number;
  ledgerId: string;
  ledgerName: string;
  referenceNumber: string;
  issuedDate: string;
  dueDate: string;
};

function asFkError(error: unknown) {
  if ((error as { code?: string }).code !== "23503") return error;
  return new PortalError("Choose a valid vendor and job.", 400);
}

function requireBill(input: BillInput) {
  if (!input.vendorName.trim() && !input.vendorId) throw new PortalError("Give this bill a vendor.");
  if (input.amount < 0) throw new PortalError("A bill's amount can't be negative.", 400);
}

export async function createBill(input: BillInput, createdBy: string): Promise<number> {
  requireBill(input);
  const sql = await db();
  try {
    const [row] = await sql`
      insert into bills (
        vendor_id, vendor_name, job_id, notes, amount, ledger_id, ledger_name, reference_number, issued_date, due_date, created_by
      ) values (
        ${input.vendorId}, ${input.vendorName.trim()}, ${input.jobId}, ${input.notes}, ${input.amount}, ${input.ledgerId},
        ${input.ledgerName}, ${input.referenceNumber}, ${input.issuedDate || new Date().toISOString().slice(0, 10)}, ${input.dueDate || null},
        ${createdBy}
      ) returning id`;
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
        amount = ${input.amount}, ledger_id = ${input.ledgerId}, ledger_name = ${input.ledgerName},
        reference_number = ${input.referenceNumber}, issued_date = ${input.issuedDate || new Date().toISOString().slice(0, 10)},
        due_date = ${input.dueDate || null}, updated_at = now()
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

/** Records a bill as paid -- portal-side bookkeeping only. Mercury has no API to mark a bill paid without matching it to a real settled transaction, so this never touches Mercury Books; it's just what staff says happened. */
export async function markBillPaid(id: number, method: BillPaidMethod, note: string): Promise<void> {
  const sql = await db();
  const rows = await sql`
    update bills set paid = true, paid_at = now(), paid_method = ${method}, paid_note = ${note}
    where id = ${id} returning id`;
  if (!rows.length) throw new PortalError("That bill no longer exists.", 404);
}

export async function markBillUnpaid(id: number): Promise<void> {
  const sql = await db();
  await sql`update bills set paid = false, paid_at = null, paid_method = '', paid_note = '' where id = ${id}`;
}

export type BillMercurySyncResult = {
  posted: number;
  remaining: number;
  errors: { billId: number; vendorName: string; message: string }[];
};

/**
 * Posts and keeps current the Mercury Books bill (an accounts-payable record, booked against
 * whichever GL ledger it's categorized under) for every bill that has an amount, a category, and
 * a vendor linked to Mercury -- idempotent and self-correcting, same shape as
 * invoices.ts's syncInvoicesToMercury: a bill's stored Mercury id plus the amount/ledger it was
 * posted with means "already posted, as of this amount," so a bill whose amount or category has
 * since changed gets its existing Mercury bill corrected in place rather than re-created. Payment
 * isn't posted here at all -- see markBillPaid. Posts at most `limit` changes per call, with a
 * short pause between, so one call can't outlast a serverless function's time limit; call again
 * while `remaining` is nonzero.
 */
export async function syncBillsToMercury(limit = 15): Promise<BillMercurySyncResult> {
  const sql = await db();
  const rows = await sql`select * from bills where amount > 0 and ledger_id <> '' and vendor_id is not null order by created_at`;
  const vendorRows = rows.length ? await sql`select * from vendors where id in ${sql(rows.map((r) => Number(r.vendor_id)))}` : [];
  const vendorById = new Map(vendorRows.map((v) => [Number(v.id), v]));

  type Posting = { billId: number; vendorName: string; post: () => Promise<void> };
  const pending: Posting[] = [];

  for (const row of rows) {
    if (billIsSynced(row)) continue;
    const vendor = vendorById.get(Number(row.vendor_id));
    const label = str(row.vendor_name) || `Bill #${row.id}`;
    pending.push({
      billId: Number(row.id),
      vendorName: label,
      post: async () => {
        if (!vendor || !vendor.mercury_recipient_id) {
          throw new PortalError(`Link ${str(vendor?.name) || label} to a Mercury Books vendor on the Vendors page first.`, 400);
        }
        const vendorRef = vendor.mercury_counterparty_id
          ? ({ tag: "counterpartyId" as const, contents: str(vendor.mercury_counterparty_id) })
          : ({ tag: "recipientId" as const, contents: str(vendor.mercury_recipient_id) });
        const line = { ledgerId: str(row.ledger_id), description: str(row.notes).slice(0, 1024) || label, amount: num(row.amount) };
        const effectiveDate = dateOnly(row.issued_date) || new Date().toISOString().slice(0, 10);
        const dueDate = dateOnly(row.due_date) || effectiveDate;

        if (!row.mercury_bill_id) {
          const created = await createMercuryBill({
            vendor: vendorRef,
            effectiveDate,
            dueDate,
            referenceNumber: str(row.reference_number) || undefined,
            notes: str(row.notes) || undefined,
            lines: [line],
          });
          await sql`
            update bills set
              mercury_bill_id = ${created.id}, mercury_bill_line_id = ${created.lines[0]?.id ?? null},
              mercury_bill_amount = ${num(row.amount)}, mercury_bill_ledger_id = ${str(row.ledger_id)}
            where id = ${row.id}`;
        } else {
          await updateMercuryBill(str(row.mercury_bill_id), {
            effectiveDate,
            dueDate,
            referenceNumber: str(row.reference_number) || undefined,
            notes: str(row.notes) || undefined,
            lineChanges: row.mercury_bill_line_id
              ? { update: [{ id: str(row.mercury_bill_line_id), amount: num(row.amount), description: line.description, ledgerId: str(row.ledger_id) }] }
              : { create: [line] },
          });
          await sql`update bills set mercury_bill_amount = ${num(row.amount)}, mercury_bill_ledger_id = ${str(row.ledger_id)} where id = ${row.id}`;
        }
      },
    });
  }

  const batch = pending.slice(0, limit);
  const errors: BillMercurySyncResult["errors"] = [];
  let posted = 0;
  for (const item of batch) {
    try {
      await item.post();
      posted++;
    } catch (err) {
      errors.push({ billId: item.billId, vendorName: item.vendorName, message: err instanceof Error ? err.message : "Failed to post." });
    }
    await new Promise((resolve) => setTimeout(resolve, 350));
  }

  return { posted, remaining: pending.length - batch.length, errors };
}

/** Every Mercury Books expense ledger, for the category picker on a bill. */
export async function listBillCategories() {
  return listMercuryExpenseLedgers();
}

export type AccountsPayableBill = {
  id: number;
  amount: number;
  issuedDate: string;
  dueDate: string;
  referenceNumber: string;
  daysPastDue: number;
};

export type AccountsPayableVendor = {
  vendorId: number | null;
  vendorName: string;
  bills: AccountsPayableBill[];
  openTotal: number;
  current: number;
  days1to30: number;
  days31to60: number;
  days61to90: number;
  days90plus: number;
};

/**
 * Every unpaid bill, grouped by vendor with a standard A/P aging breakdown
 * (current, 1-30, 31-60, 61-90, 90+ days past due), sorted by what's owed
 * each vendor, highest first. A bill with no due date is treated as current,
 * same as invoices.ts does when a job has no payment terms to compute one.
 */
export async function listAccountsPayable(): Promise<AccountsPayableVendor[]> {
  const sql = await db();
  const rows = await sql`select * from bills where paid = false order by due_date nulls last, created_at`;
  const today = new Date().toISOString().slice(0, 10);

  const byVendor = new Map<string, AccountsPayableVendor>();
  for (const r of rows) {
    const vendorId = r.vendor_id == null ? null : num(r.vendor_id);
    const vendorName = str(r.vendor_name) || `Bill #${r.id}`;
    const key = vendorId == null ? `name:${vendorName.toLowerCase()}` : `id:${vendorId}`;
    const dueDate = dateOnly(r.due_date);
    const daysPastDue = dueDate && dueDate < today
      ? Math.floor((Date.parse(today) - Date.parse(dueDate)) / 86400000)
      : 0;
    const amount = num(r.amount);

    const entry = byVendor.get(key) || {
      vendorId, vendorName, bills: [], openTotal: 0, current: 0, days1to30: 0, days31to60: 0, days61to90: 0, days90plus: 0,
    };
    entry.bills.push({ id: num(r.id), amount, issuedDate: dateOnly(r.issued_date), dueDate, referenceNumber: str(r.reference_number), daysPastDue });
    entry.openTotal += amount;
    if (daysPastDue <= 0) entry.current += amount;
    else if (daysPastDue <= 30) entry.days1to30 += amount;
    else if (daysPastDue <= 60) entry.days31to60 += amount;
    else if (daysPastDue <= 90) entry.days61to90 += amount;
    else entry.days90plus += amount;
    byVendor.set(key, entry);
  }

  return [...byVendor.values()].sort((a, b) => b.openTotal - a.openTotal);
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
