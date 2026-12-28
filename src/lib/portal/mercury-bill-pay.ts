import { db } from "./db";
import { sendEmail } from "./email";
import type { MercuryBillSend } from "./types";

/**
 * Mercury has no API for creating or approving a Bill Pay item -- the public API only covers
 * reading accounts/transactions and sending money to recipients already on file. But Mercury
 * Bill Pay does accept bills forwarded to a dedicated inbox address, which it OCR-reads into a
 * bill awaiting approval in Mercury's own dashboard. This is that one-way bridge: email the file
 * there. There's no way to read back whether/when it was actually approved.
 */
const MERCURY_BILL_PAY_INBOX = process.env.MERCURY_BILL_PAY_INBOX || "gotts-merch@ap.mercury.com";

type Row = Record<string, unknown>;
const str = (v: unknown) => (v == null ? "" : String(v));
const tsStr = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);

export async function mercurySendsForFiles(fileIds: number[]): Promise<Map<number, MercuryBillSend[]>> {
  if (!fileIds.length) return new Map();
  const sql = await db();
  const rows = await sql`
    select * from mercury_bill_sends where folder_file_id in ${sql(fileIds)} order by sent_at desc`;
  const byFile = new Map<number, MercuryBillSend[]>();
  for (const r of rows as Row[]) {
    const id = Number(r.folder_file_id);
    byFile.set(id, [...(byFile.get(id) || []), { sentBy: str(r.sent_by), sentAt: tsStr(r.sent_at) || "" }]);
  }
  return byFile;
}

/**
 * Emails one already-uploaded file to Mercury's Bill Pay inbox and logs that it was sent.
 * `contextLabel` (e.g. "PO #GM42 -- Acme Printing") goes in the email body so whoever reviews it
 * in Mercury can match it back to the right vendor/order, since Mercury's OCR won't know that.
 */
export async function sendFileToMercuryBillPay(input: {
  fileId: number;
  fileName: string;
  fileUrl: string;
  contextLabel: string;
  sentBy: string;
}): Promise<MercuryBillSend> {
  const fileRes = await fetch(input.fileUrl);
  if (!fileRes.ok) throw new Error(`Couldn't fetch the file to send (${fileRes.status}).`);
  const buffer = Buffer.from(await fileRes.arrayBuffer());

  await sendEmail({
    to: MERCURY_BILL_PAY_INBOX,
    subject: `Bill: ${input.contextLabel}`,
    html: `<p>Bill for ${input.contextLabel}, sent from the portal for Mercury Bill Pay approval.</p>`,
    attachments: [{ filename: input.fileName, content: buffer.toString("base64") }],
  });

  const sql = await db();
  const [row] = await sql`
    insert into mercury_bill_sends (folder_file_id, sent_by)
    values (${input.fileId}, ${input.sentBy})
    returning *`;
  return { sentBy: str(row.sent_by), sentAt: tsStr(row.sent_at) || "" };
}
