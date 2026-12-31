import { db } from "./db";
import { PortalError } from "./http";
import { listMercuryVendors } from "./mercury";
import type { Address, Vendor } from "./types";

type Row = Record<string, unknown>;

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);
const str = (v: unknown) => (v == null ? "" : String(v));

function toAddress(r: Row): Address {
  return {
    name: str(r.address_name),
    line1: str(r.address_line1),
    line2: str(r.address_line2),
    city: str(r.address_city),
    state: str(r.address_state),
    zip: str(r.address_zip),
    country: str(r.address_country) || "US",
  };
}

function toVendor(r: Row): Vendor {
  return {
    id: Number(r.id),
    name: str(r.name),
    contactName: str(r.contact_name),
    email: str(r.email),
    phone: str(r.phone),
    address: toAddress(r),
    notes: str(r.notes),
    mercuryRecipientId: r.mercury_recipient_id == null ? null : str(r.mercury_recipient_id),
    mercuryCounterpartyId: r.mercury_counterparty_id == null ? null : str(r.mercury_counterparty_id),
    mercuryVendorName: str(r.mercury_vendor_name),
    createdAt: iso(r.created_at) || "",
    updatedAt: iso(r.updated_at) || "",
  };
}

export async function listVendors(): Promise<Vendor[]> {
  const sql = await db();
  const rows = await sql`select * from vendors order by lower(name)`;
  return rows.map(toVendor);
}

export async function getVendor(id: number): Promise<Vendor | null> {
  const sql = await db();
  const [row] = await sql`select * from vendors where id = ${id}`;
  return row ? toVendor(row) : null;
}

export type VendorInput = {
  name: string;
  contactName: string;
  email: string;
  phone: string;
  address: Address;
  notes: string;
};

function requireVendor(input: VendorInput) {
  if (!input.name.trim()) throw new PortalError("Give the vendor a name.");
}

export async function createVendor(input: VendorInput): Promise<number> {
  requireVendor(input);
  const sql = await db();
  const a = input.address;
  const [row] = await sql`
    insert into vendors (
      name, contact_name, email, phone,
      address_name, address_line1, address_line2, address_city, address_state, address_zip, address_country, notes
    ) values (
      ${input.name}, ${input.contactName}, ${input.email}, ${input.phone},
      ${a.name}, ${a.line1}, ${a.line2}, ${a.city}, ${a.state}, ${a.zip}, ${a.country}, ${input.notes}
    ) returning id`;
  return Number(row.id);
}

export async function updateVendor(id: number, input: VendorInput): Promise<void> {
  requireVendor(input);
  const sql = await db();
  const a = input.address;
  const rows = await sql`
    update vendors set
      name = ${input.name}, contact_name = ${input.contactName}, email = ${input.email}, phone = ${input.phone},
      address_name = ${a.name}, address_line1 = ${a.line1}, address_line2 = ${a.line2}, address_city = ${a.city},
      address_state = ${a.state}, address_zip = ${a.zip}, address_country = ${a.country},
      notes = ${input.notes}, updated_at = now()
    where id = ${id} returning id`;
  if (!rows.length) throw new PortalError("That vendor no longer exists.", 404);
}

export async function deleteVendor(id: number): Promise<void> {
  const sql = await db();
  await sql`delete from vendors where id = ${id}`;
}

/**
 * Auto-links every not-yet-linked vendor whose name matches, case-insensitively, exactly one
 * Mercury Books vendor -- a bulk pass over the same one-time pick setVendorMercuryLink() does by
 * hand, since Mercury's API still can't create a vendor, only list ones already there. A vendor
 * with no match, or more than one, is left for staff to pick manually.
 */
const normalizeName = (name: string) => name.trim().toLowerCase().replace(/[.,]/g, "").replace(/\s+/g, " ");

export async function syncVendorsToMercury(): Promise<{
  linked: { vendorId: number; vendorName: string; mercuryName: string }[];
  unmatched: { vendorId: number; vendorName: string; reason: string }[];
  mercuryVendorCount: number;
}> {
  const [vendors, mercuryVendors] = await Promise.all([listVendors(), listMercuryVendors()]);
  const byName = new Map<string, typeof mercuryVendors>();
  for (const mv of mercuryVendors) {
    const key = normalizeName(mv.name);
    byName.set(key, [...(byName.get(key) || []), mv]);
  }

  const linked: { vendorId: number; vendorName: string; mercuryName: string }[] = [];
  const unmatched: { vendorId: number; vendorName: string; reason: string }[] = [];
  for (const v of vendors) {
    if (v.mercuryRecipientId) continue;
    const matches = byName.get(normalizeName(v.name)) || [];
    if (matches.length === 1) {
      await setVendorMercuryLink(v.id, { recipientId: matches[0].recipientId, counterpartyId: matches[0].counterpartyId, name: matches[0].name });
      linked.push({ vendorId: v.id, vendorName: v.name, mercuryName: matches[0].name });
    } else {
      unmatched.push({ vendorId: v.id, vendorName: v.name, reason: matches.length ? "Multiple Mercury vendors share this name" : "No matching Mercury vendor found" });
    }
  }
  return { linked, unmatched, mercuryVendorCount: mercuryVendors.length };
}

/** Links (or, passed null, unlinks) this vendor to a Mercury Books vendor -- a one-time manual pick, since Mercury's API can only list existing vendors, not create one. */
export async function setVendorMercuryLink(
  id: number,
  link: { recipientId: string; counterpartyId: string | null; name: string } | null,
): Promise<void> {
  const sql = await db();
  const rows = await sql`
    update vendors set
      mercury_recipient_id = ${link?.recipientId ?? null},
      mercury_counterparty_id = ${link?.counterpartyId ?? null},
      mercury_vendor_name = ${link?.name ?? ""},
      updated_at = now()
    where id = ${id} returning id`;
  if (!rows.length) throw new PortalError("That vendor no longer exists.", 404);
}
