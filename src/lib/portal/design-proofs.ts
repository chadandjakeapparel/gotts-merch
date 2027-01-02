import { put } from "@vercel/blob";
import { randomBytes } from "node:crypto";
import { deleteBlobs } from "./blob";
import { db } from "./db";
import { visitorFolder } from "./design-visitors";
import { listAllDesignerProducts } from "./designer-catalog-db";
import { getDesignerProductColors } from "./designer-product-colors";
import { addFolderFile, findOrCreateFolder } from "./files";
import { PortalError } from "./http";

/**
 * Virtual proofs: a picture of each decorated side, drawn in the shopper's
 * browser. The one for a design still being worked on is replaced as it
 * changes; "Add to cart" and "Save" each keep their own copy.
 */

const UPLOADED_BY = "Designer proof";
const PROOF_FOLDER = "Virtual Proofs";
/** Images per rolling 24 hours -- a public upload, so it needs a ceiling. */
const LIMIT_PER_IP = 400;
const LIMIT_TOTAL = 3000;

export const PROOF_KINDS = { draft: "In progress", cart: "Added to cart", saved: "Saved" } as const;
export type ProofKind = keyof typeof PROOF_KINDS;

export async function saveProofs(input: {
  visitorId: string;
  ip: string;
  email: string;
  kind: ProofKind;
  /** Groups the sides of one proof; the cart carries it through to checkout. */
  key: string;
  productId: string;
  colorId: string;
  images: { sideId: string; data: Buffer }[];
}): Promise<void> {
  const product = (await listAllDesignerProducts()).find((p) => p.id === input.productId);
  if (!product) throw new PortalError("Unknown product.");
  const colors = (await getDesignerProductColors())[product.id] ?? product.colors;
  const color = colors.find((c) => c.id === input.colorId)?.name ?? input.colorId;
  // A work-in-progress is one per product and color.
  const key = input.kind === "draft" ? `draft:${product.id}:${input.colorId}` : input.key;

  const sql = await db();
  const [recent] = await sql`
    select count(*)::int as total, count(*) filter (where ip = ${input.ip})::int as address
    from design_proofs where updated_at > now() - interval '24 hours'`;
  if (recent.address >= LIMIT_PER_IP || recent.total >= LIMIT_TOTAL) {
    throw new PortalError("Too many proofs today.", 429);
  }

  const parentId = await visitorFolder(input.visitorId, input.email, UPLOADED_BY);
  const folderId = await findOrCreateFolder(PROOF_FOLDER, parentId, UPLOADED_BY);

  for (const image of input.images) {
    const side = product.sides.find((s) => s.id === image.sideId);
    if (!side) continue;
    const name = `${PROOF_KINDS[input.kind]} -- ${product.name} (${color}) -- ${side.label}.jpg`;
    const blob = await put(`folder-files/${folderId}/proof-${randomBytes(12).toString("hex")}.jpg`, image.data, {
      access: "public",
      contentType: "image/jpeg",
    });
    const [previous] = await sql`
      select p.file_id, f.url from design_proofs p left join folder_files f on f.id = p.file_id
      where p.visitor_id = ${input.visitorId} and p.proof_key = ${key} and p.side_id = ${side.id}`;
    let fileId = previous?.url ? Number(previous.file_id) : null;
    if (fileId) {
      await sql`update folder_files set url = ${blob.url}, size = ${image.data.length}, created_at = now() where id = ${fileId}`;
      await deleteBlobs([String(previous.url)]);
    } else {
      const file = await addFolderFile(folderId, { fileName: name, url: blob.url, contentType: "image/jpeg", size: image.data.length }, UPLOADED_BY);
      fileId = file.id;
    }
    await sql`
      insert into design_proofs (visitor_id, ip, proof_key, side_id, file_id)
      values (${input.visitorId}, ${input.ip}, ${key}, ${side.id}, ${fileId})
      on conflict (visitor_id, proof_key, side_id) do update set file_id = ${fileId}, ip = ${input.ip}, updated_at = now()`;
  }
}

/** The proofs made when these items went into the cart, for filing with the order. */
export async function fetchProofs(keys: string[]): Promise<{ fileName: string; data: Buffer }[]> {
  const wanted = keys.filter((k) => k && !k.startsWith("draft:"));
  if (!wanted.length) return [];
  const sql = await db();
  const files = await sql`
    select f.file_name, f.url from design_proofs p join folder_files f on f.id = p.file_id
    where p.proof_key in ${sql(wanted)} order by f.id`;
  const proofs = [];
  for (const file of files) {
    const response = await fetch(String(file.url));
    if (!response.ok) continue;
    const name = String(file.file_name).replace(`${PROOF_KINDS.cart} -- `, "Virtual proof -- ");
    proofs.push({ fileName: name, data: Buffer.from(await response.arrayBuffer()) });
  }
  return proofs;
}
