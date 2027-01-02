import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { db } from "./db";
import { findOrCreateFolder } from "./files";

/**
 * Who's who in the public designer tool. Everything a visitor makes (AI logos,
 * virtual proofs) is filed in Portal Documents > Customer Designs, in a
 * "Guest" folder that takes their email once they save or check out.
 */

const COOKIE = "gm_ai_visitor";
const ROOT_FOLDER = "Customer Designs";

const guestFolderName = (visitorId: string) => `Guest ${visitorId.slice(0, 8)}`;

/** This browser's id, or "" if it hasn't been given one. */
export async function readVisitorId(): Promise<string> {
  const value = (await cookies()).get(COOKIE)?.value ?? "";
  return /^[a-f0-9]{32}$/.test(value) ? value : "";
}

/** This browser's id, issuing one if needed -- only from a route handler, since it sets a cookie. */
export async function ensureVisitorId(): Promise<string> {
  const id = (await readVisitorId()) || randomBytes(16).toString("hex");
  (await cookies()).set(COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 730,
  });
  return id;
}

/** The folder this visitor's work goes in, created on first use. */
export async function visitorFolder(visitorId: string, sessionEmail: string, createdBy: string): Promise<number> {
  const sql = await db();
  let email = sessionEmail.trim().toLowerCase();
  if (email) {
    await rememberEmail(visitorId, email);
  } else {
    const [known] = await sql`select email from design_visitors where visitor_id = ${visitorId}`;
    email = String(known?.email ?? "");
  }
  const rootId = await findOrCreateFolder(ROOT_FOLDER, null, createdBy);
  return findOrCreateFolder(email || guestFolderName(visitorId), rootId, createdBy);
}

async function rememberEmail(visitorId: string, email: string) {
  const sql = await db();
  await sql`
    insert into design_visitors (visitor_id, email) values (${visitorId}, ${email})
    on conflict (visitor_id) do update set email = ${email}, updated_at = now()`;
}

/** Once a guest gives their email (saving a design or checking out), their folder takes that name. */
export async function claimDesigns(visitorId: string, rawEmail: string): Promise<void> {
  const email = rawEmail.trim().toLowerCase();
  if (!visitorId || !email.includes("@")) return;
  await rememberEmail(visitorId, email);

  const sql = await db();
  const [guest] = await sql`
    select f.id, f.parent_folder_id from file_folders f join file_folders p on p.id = f.parent_folder_id
    where p.name = ${ROOT_FOLDER} and f.name = ${guestFolderName(visitorId)}`;
  if (!guest) return;
  const [existing] = await sql`
    select id from file_folders where parent_folder_id = ${guest.parent_folder_id} and name = ${email} order by id limit 1`;
  if (!existing) {
    await sql`update file_folders set name = ${email}, updated_at = now() where id = ${guest.id}`;
    return;
  }
  // Merge. Deleting a folder takes its subfolders' file records with it, so everything has to move out first.
  await sql.begin(async (tx) => {
    const children = await tx`select id, name from file_folders where parent_folder_id = ${guest.id}`;
    for (const child of children) {
      const [twin] = await tx`
        select id from file_folders where parent_folder_id = ${existing.id} and name = ${child.name} order by id limit 1`;
      if (twin) await tx`update folder_files set folder_id = ${twin.id} where folder_id = ${child.id}`;
      else await tx`update file_folders set parent_folder_id = ${existing.id} where id = ${child.id}`;
    }
    await tx`update folder_files set folder_id = ${existing.id} where folder_id = ${guest.id}`;
    await tx`delete from file_folders where id = ${guest.id}`;
  });
}
