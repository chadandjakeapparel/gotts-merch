import { randomBytes } from "node:crypto";
import {
  FONTS,
  INK_COLORS,
  MAX_LAYERS,
  MAX_TEXT_LENGTH,
  type CustomDesign,
  type DesignLayer,
  type DesignProductOption,
  type GarmentPlaceholder,
  type ImageLayer,
  type TextLayer,
} from "./design-constants";
import { getSiteContent } from "./content";
import { addActivity, createLead } from "./portal/crm";
import { db } from "./portal/db";
import { sendEmail } from "./portal/email";
import { PortalError } from "./portal/http";

type Row = Record<string, unknown>;
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);
const num = (v: unknown) => Number(v) || 0;
const str = (v: unknown) => (v == null ? "" : String(v));

// Unambiguous characters only (no 0/O/1/l/i), so a code is easy to read back over the phone.
const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
function newCode(length = 7) {
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

const VALID_FONTS = new Set(FONTS.map((f) => f.family));
const VALID_COLORS = new Set(INK_COLORS.map((c) => c.hex));
const PLACEHOLDERS = new Set<GarmentPlaceholder>(["black-tee", "white-hoodie", "grey-crewneck"]);

function clampNum(value: unknown, min: number, max: number, fallback: number) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function parseLayersValue(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

/** Trusts nothing from the client: every layer is rebuilt field by field from known-good values. */
function sanitizeLayers(value: unknown): DesignLayer[] {
  return parseLayersValue(value).slice(0, MAX_LAYERS).map((raw, i): DesignLayer => {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const id = typeof r.id === "string" && r.id ? r.id.slice(0, 40) : `layer-${i}`;
    const placement = {
      x: clampNum(r.x, 0, 100, 50),
      y: clampNum(r.y, 0, 100, 50),
      rotation: clampNum(r.rotation, -180, 180, 0),
    };

    if (r.kind === "image" && typeof r.imageUrl === "string" && /^https:\/\//.test(r.imageUrl)) {
      const image: ImageLayer = {
        id,
        kind: "image",
        ...placement,
        imageUrl: r.imageUrl.trim().slice(0, 500),
        aspectRatio: clampNum(r.aspectRatio, 0.05, 20, 1),
        widthPct: clampNum(r.widthPct, 3, 100, 40),
        bgRemovable: Boolean(r.bgRemovable),
      };
      return image;
    }

    const text: TextLayer = {
      id,
      kind: "text",
      ...placement,
      content: typeof r.content === "string" ? r.content.slice(0, MAX_TEXT_LENGTH) : "",
      fontFamily: typeof r.fontFamily === "string" && VALID_FONTS.has(r.fontFamily) ? r.fontFamily : FONTS[0].family,
      fontSize: clampNum(r.fontSize, 8, 160, 32),
      color: typeof r.color === "string" && VALID_COLORS.has(r.color) ? r.color : INK_COLORS[1].hex,
      bold: Boolean(r.bold),
      italic: Boolean(r.italic),
    };
    return text;
  });
}

function sanitizeProductId(value: unknown): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function asFkError(error: unknown) {
  return (error as { code?: string }).code === "23503" ? new PortalError("Choose a valid product.", 400) : error;
}

function toProductFromJoin(r: Row): DesignProductOption | null {
  if (r.product_id == null) return null;
  const placeholder = typeof r.product_placeholder === "string" && PLACEHOLDERS.has(r.product_placeholder as GarmentPlaceholder)
    ? (r.product_placeholder as GarmentPlaceholder)
    : null;
  return {
    id: num(r.product_id),
    label: str(r.product_label) || "Untitled product",
    imageUrl: str(r.product_image_url),
    placeholder,
    printArea: {
      left: num(r.print_left) || 37,
      top: num(r.print_top) || 28,
      width: num(r.print_width) || 26,
      height: num(r.print_height) || 38,
    },
  };
}

function toDesign(r: Row): CustomDesign {
  return {
    code: String(r.code),
    product: toProductFromJoin(r),
    layers: sanitizeLayers(r.layers),
    createdAt: iso(r.created_at) || "",
    updatedAt: iso(r.updated_at) || "",
  };
}

export type DesignSummary = {
  code: string;
  product: DesignProductOption | null;
  /** Every text layer's content, joined -- lets staff recognize a design without opening it. */
  textSummary: string;
  imageCount: number;
  layerCount: number;
  createdAt: string;
  updatedAt: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  /** The CRM lead this design's first save created, if its customer info was present. */
  leadId: number | null;
};

function toDesignSummary(r: Row): DesignSummary {
  const layers = sanitizeLayers(r.layers);
  const texts = layers.filter((l): l is TextLayer => l.kind === "text").map((l) => l.content).filter(Boolean);
  return {
    code: String(r.code),
    product: toProductFromJoin(r),
    textSummary: texts.join(" / ").slice(0, 160),
    imageCount: layers.filter((l) => l.kind === "image").length,
    layerCount: layers.length,
    createdAt: iso(r.created_at) || "",
    updatedAt: iso(r.updated_at) || "",
    customerName: str(r.customer_name),
    customerEmail: str(r.customer_email),
    customerPhone: str(r.customer_phone),
    leadId: r.lead_id == null ? null : num(r.lead_id),
  };
}

/** For staff, in the portal: every saved design, most recently updated first. */
export async function listAllDesigns(limit = 1000): Promise<DesignSummary[]> {
  const sql = await db();
  const rows = await sql`
    select
      cd.code, cd.layers, cd.created_at, cd.updated_at, cd.customer_name, cd.customer_email, cd.customer_phone, cd.lead_id,
      dp.id as product_id, dp.label as product_label, dp.image_url as product_image_url,
      dp.placeholder as product_placeholder, dp.print_left, dp.print_top, dp.print_width, dp.print_height
    from custom_designs cd
    left join design_products dp on dp.id = cd.product_id
    order by cd.updated_at desc
    limit ${limit}`;
  return rows.map(toDesignSummary);
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Best-effort: a Resend hiccup should never block the design save or the lead that already got created from it. */
async function notifyStaffOfDesign(input: { leadId: number; customerName: string; customerEmail: string; code: string; productLabel: string }) {
  try {
    const [content, siteUrl] = [await getSiteContent(), (process.env.NEXT_PUBLIC_SITE_URL || "https://gottsmerch.com").replace(/\/$/, "")];
    if (!content.inquiryEmail) return;
    await sendEmail({
      to: content.inquiryEmail,
      subject: `New custom design from ${input.customerName}`,
      html: [
        `<p><strong>${escapeHtml(input.customerName)}</strong> (${escapeHtml(input.customerEmail)}) just saved a custom design${input.productLabel ? ` for a ${escapeHtml(input.productLabel)}` : ""}.</p>`,
        `<p><a href="${siteUrl}/custom-designer/${input.code}">View their design</a></p>`,
        `<p><a href="${siteUrl}/portal/crm?lead=${input.leadId}">Open the CRM lead</a></p>`,
      ].join("\n"),
    });
  } catch (error) {
    console.error("[custom designer] staff notification failed", error);
  }
}

export type DesignCustomerInfo = { name: string; email: string; phone: string };

function requireCustomerInfo(customer: DesignCustomerInfo) {
  if (!customer.name.trim() || !customer.email.trim() || !customer.email.includes("@")) {
    throw new PortalError("Enter your name and email so we can follow up on your design.");
  }
}

/**
 * Saves a brand-new design and, since this is the customer's first save,
 * also creates a CRM lead and emails staff -- a saved design used to just
 * hand back a link nobody on staff was alerted to.
 */
export async function createDesign(productId: unknown, layers: unknown, customer: DesignCustomerInfo): Promise<string> {
  requireCustomerInfo(customer);
  const sql = await db();
  const pid = sanitizeProductId(productId);
  if (!pid) throw new PortalError("Choose a product first.");
  const l = sanitizeLayers(layers);
  const name = customer.name.trim().slice(0, 120);
  const email = customer.email.trim().slice(0, 200);
  const phone = customer.phone.trim().slice(0, 80);

  let code: string | null = null;
  try {
    for (let attempt = 0; attempt < 5 && !code; attempt++) {
      const candidate = newCode();
      try {
        await sql`
          insert into custom_designs (code, product_id, layers, customer_name, customer_email, customer_phone)
          values (${candidate}, ${pid}, ${sql.json(l)}, ${name}, ${email}, ${phone})`;
        code = candidate;
      } catch (error) {
        if ((error as { code?: string }).code !== "23505") throw error;
      }
    }
  } catch (error) {
    throw asFkError(error);
  }
  if (!code) throw new PortalError("Couldn't generate a design link. Try again.", 500);

  // The design itself is already saved at this point -- a hiccup creating the lead or notifying
  // staff should never take that away from the customer, so it's logged rather than thrown.
  try {
    const [product] = await sql`select label from design_products where id = ${pid}`;
    const productLabel = str(product?.label);
    const leadId = await createLead(
      {
        companyName: "",
        contactName: name,
        jobName: `Custom design${productLabel ? ` — ${productLabel}` : ""}`,
        email,
        phone,
        source: "Custom Designer",
        contactMethod: "email",
        estimatedValue: 0,
        owner: "",
        notes: `Submitted a custom design: ${(process.env.NEXT_PUBLIC_SITE_URL || "https://gottsmerch.com").replace(/\/$/, "")}/custom-designer/${code}`,
      },
      "Custom Designer",
    );
    await sql`update custom_designs set lead_id = ${leadId} where code = ${code}`;
    await notifyStaffOfDesign({ leadId, customerName: name, customerEmail: email, code, productLabel });
  } catch (error) {
    console.error("[custom designer] couldn't create a lead for design", code, error);
  }

  return code;
}

export async function getDesignByCode(code: string): Promise<CustomDesign | null> {
  const sql = await db();
  const [row] = await sql`
    select
      cd.code, cd.layers, cd.created_at, cd.updated_at,
      dp.id as product_id, dp.label as product_label, dp.image_url as product_image_url,
      dp.placeholder as product_placeholder, dp.print_left, dp.print_top, dp.print_width, dp.print_height
    from custom_designs cd
    left join design_products dp on dp.id = cd.product_id
    where lower(cd.code) = ${code.toLowerCase()}`;
  return row ? toDesign(row) : null;
}

export async function updateDesign(code: string, productId: unknown, layers: unknown): Promise<void> {
  const sql = await db();
  const pid = sanitizeProductId(productId);
  if (!pid) throw new PortalError("Choose a product first.");
  const l = sanitizeLayers(layers);
  let leadId: number | null = null;
  try {
    const rows = await sql`
      update custom_designs set product_id = ${pid}, layers = ${sql.json(l)}, updated_at = now()
      where lower(code) = ${code.toLowerCase()} returning id, lead_id`;
    if (!rows.length) throw new PortalError("That design link no longer exists.", 404);
    leadId = rows[0].lead_id == null ? null : num(rows[0].lead_id);
  } catch (error) {
    throw asFkError(error);
  }
  if (leadId != null) {
    try {
      await addActivity(leadId, "note", "Customer updated their custom design.", "Custom Designer");
    } catch (error) {
      console.error("[custom designer] couldn't log a design update on lead", leadId, error);
    }
  }
}
