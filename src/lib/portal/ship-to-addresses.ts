import { db } from "./db";
import { PortalError } from "./http";
import type { Address, ShipToAddressPreset } from "./types";

type Row = Record<string, unknown>;

const str = (v: unknown) => (v == null ? "" : String(v));

function toPreset(r: Row): ShipToAddressPreset {
  return {
    id: Number(r.id),
    label: str(r.label),
    name: str(r.name),
    line1: str(r.line1),
    line2: str(r.line2),
    city: str(r.city),
    state: str(r.state),
    zip: str(r.zip),
    country: str(r.country) || "US",
  };
}

export async function listShipToAddressPresets(): Promise<ShipToAddressPreset[]> {
  const sql = await db();
  const rows = await sql`select * from po_ship_to_addresses order by label`;
  return rows.map(toPreset);
}

export type ShipToAddressPresetInput = { label: string } & Address;

export async function createShipToAddressPreset(input: ShipToAddressPresetInput): Promise<ShipToAddressPreset> {
  const label = input.label.trim();
  if (!label) throw new PortalError("Give this address a label, like \"Main Warehouse\".");
  const sql = await db();
  const [row] = await sql`
    insert into po_ship_to_addresses (label, name, line1, line2, city, state, zip, country)
    values (${label}, ${input.name}, ${input.line1}, ${input.line2}, ${input.city}, ${input.state}, ${input.zip}, ${input.country || "US"})
    returning *`;
  return toPreset(row);
}

export async function deleteShipToAddressPreset(id: number): Promise<void> {
  const sql = await db();
  await sql`delete from po_ship_to_addresses where id = ${id}`;
}
