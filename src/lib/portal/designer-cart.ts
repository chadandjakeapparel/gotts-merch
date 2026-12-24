import { put } from "@vercel/blob";
import type { Design } from "@/components/designer/design-types";
import { countInkColors } from "@/components/designer/design-types";
import { PRODUCTS } from "@/lib/designer-catalog";
import { calculatePrice } from "@/lib/designer-pricing";
import { createCustomer } from "./customers";
import { db } from "./db";
import { getDesignerPricing } from "./designer-pricing";
import { getDesignerProductColors } from "./designer-product-colors";
import { saveDesignerDesign } from "./designer-saved-designs";
import { sendEmail } from "./email";
import { getEmailFrom } from "./email-settings";
import { addFolderFile } from "./files";
import { PortalError } from "./http";
import { addJobActivity, createJob, ensureJobArtFolder, getJob, type JobLineItemInput } from "./jobs";
import { createPaypalOrder, capturePaypalOrder } from "./paypal";
import { safeContentType } from "./upload";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

const str = (v: unknown) => (v == null ? "" : String(v));
const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const DATA_URL_RE = /^data:([^;]+);base64,(.+)$/;

interface SubmittedArtUpload {
  fileName: string;
  buffer: Buffer;
  contentType: string;
}

/**
 * Pulls the raw uploaded image files out of a design -- the customer's
 * actual print-ready art -- separately from the composed mockup/proof the
 * designer renders on screen. The uploaded file never touches Blob storage
 * at upload time (see Designer.tsx's handleUpload): it's embedded directly
 * in the design JSON as a base64 data URL, so this is the one place it
 * finally becomes a real, separately downloadable file.
 */
function extractSubmittedArt(design: Design, productName: string): SubmittedArtUpload[] {
  const uploads: SubmittedArtUpload[] = [];
  for (const [sideId, elements] of Object.entries(design.sides)) {
    for (const el of elements) {
      if (el.type !== "image") continue;
      const match = DATA_URL_RE.exec(el.src);
      if (!match) continue;
      const [, , base64] = match;
      let buffer: Buffer;
      try {
        buffer = Buffer.from(base64, "base64");
      } catch {
        continue;
      }
      if (!buffer.length) continue;
      // Never trust the data URL's own declared mime type (client-controlled,
      // same as a raw upload's file.type) -- map through the original
      // filename's extension against the same safe allowlist every other
      // upload in this app uses.
      const extMatch = /\.([a-zA-Z0-9]+)$/.exec(el.name || "");
      const extension = extMatch ? extMatch[1].toLowerCase() : "";
      uploads.push({
        fileName: el.name || `${productName}-${sideId}${extension ? `.${extension}` : ".png"}`,
        buffer,
        contentType: safeContentType(extension),
      });
    }
  }
  return uploads;
}

export interface CartItemInput {
  productId: string;
  colorId: string;
  design: Design;
  /** Pieces ordered per size label. */
  quantities: Record<string, number>;
  rushId: string | null;
}

export interface CheckoutCustomerInput {
  name: string;
  email: string;
  phone: string;
  shippingName: string;
  shippingLine1: string;
  shippingLine2: string;
  shippingCity: string;
  shippingState: string;
  shippingZip: string;
  shippingCountry: string;
  billingName: string;
  billingLine1: string;
  billingLine2: string;
  billingCity: string;
  billingState: string;
  billingZip: string;
  billingCountry: string;
}

/** Recomputes one cart item's price server-side -- never trusts a client-sent total. */
async function priceItem(
  pricing: Awaited<ReturnType<typeof getDesignerPricing>>,
  item: CartItemInput,
) {
  const product = PRODUCTS.find((p) => p.id === item.productId);
  if (!product) throw new PortalError("One of the items in your cart is no longer available.");
  const sideColors = product.sides.map((s) => countInkColors(item.design.sides[s.id] ?? [], pricing.maxColors));
  const price = calculatePrice(pricing, {
    productId: product.id,
    quantities: item.quantities,
    sideColors,
    rushId: item.rushId ?? undefined,
  });
  return { product, price };
}

/**
 * Validates the cart, recomputes its total from the current pricing config
 * (not whatever the client sent), creates a PayPal order for that total, and
 * stashes the cart + customer details against the order id so the capture
 * step below has everything it needs without trusting the client again.
 */
export async function createCheckoutSession(
  items: CartItemInput[],
  customer: CheckoutCustomerInput,
): Promise<{ orderId: string; totalCents: number }> {
  if (!items.length) throw new PortalError("Your cart is empty.");
  if (items.length > 50) throw new PortalError("That's too many items for one order -- split it up and try again.");
  if (!customer.email.trim()) throw new PortalError("An email is required to check out.");
  if (!customer.shippingLine1.trim() || !customer.shippingCity.trim() || !customer.shippingState.trim() || !customer.shippingZip.trim()) {
    throw new PortalError("Enter a complete shipping address.");
  }
  if (!customer.billingLine1.trim() || !customer.billingCity.trim() || !customer.billingState.trim() || !customer.billingZip.trim()) {
    throw new PortalError("Enter a complete billing address.");
  }

  const [pricing, colorOverrides] = await Promise.all([getDesignerPricing(), getDesignerProductColors()]);

  let subtotalCents = 0;
  for (const item of items) {
    const { product, price } = await priceItem(pricing, item);
    const colors = colorOverrides[product.id] ?? product.colors;
    if (!colors.some((c) => c.id === item.colorId)) {
      throw new PortalError("One of the items in your cart has a color that's no longer available.");
    }
    if (price.quantity < 1) throw new PortalError("Every item needs at least one size with a quantity.");
    subtotalCents += Math.round(price.total * 100);
  }
  if (subtotalCents <= 0) throw new PortalError("Your cart's total must be more than $0.");

  const totalCents = subtotalCents;
  const { orderId } = await createPaypalOrder({
    amount: totalCents / 100,
    description: `Online order -- ${items.length} item${items.length === 1 ? "" : "s"}`,
    shipping: {
      name: customer.shippingName || customer.name,
      line1: customer.shippingLine1,
      line2: customer.shippingLine2,
      city: customer.shippingCity,
      state: customer.shippingState,
      zip: customer.shippingZip,
      country: customer.shippingCountry || "US",
    },
  });

  const sql = await db();
  const cartJson = JSON.parse(JSON.stringify(items));
  await sql`
    insert into designer_checkout_sessions (
      paypal_order_id, cart, customer_name, customer_email, customer_phone,
      shipping_name, shipping_line1, shipping_line2, shipping_city, shipping_state, shipping_zip, shipping_country,
      billing_name, billing_line1, billing_line2, billing_city, billing_state, billing_zip, billing_country,
      subtotal_cents, total_cents
    ) values (
      ${orderId}, ${sql.json(cartJson)}, ${customer.name}, ${customer.email}, ${customer.phone},
      ${customer.shippingName}, ${customer.shippingLine1}, ${customer.shippingLine2}, ${customer.shippingCity},
      ${customer.shippingState}, ${customer.shippingZip}, ${customer.shippingCountry || "US"},
      ${customer.billingName || customer.shippingName}, ${customer.billingLine1}, ${customer.billingLine2}, ${customer.billingCity},
      ${customer.billingState}, ${customer.billingZip}, ${customer.billingCountry || "US"},
      ${subtotalCents}, ${totalCents}
    )`;

  return { orderId, totalCents };
}

/**
 * Captures the PayPal order and, the first time this succeeds for a given
 * order, turns it into a Customer + Job (with one line item per cart
 * item/size) + a paid job_payments row, exactly like a staff-created order
 * would look on the Job Board. Idempotent -- called again for an
 * already-paid session (e.g. the webhook's fallback racing the client's
 * direct call) just returns the same jobId rather than double-creating
 * anything.
 */
export async function captureCheckoutSession(orderId: string, siteUrl: string): Promise<{ jobId: number }> {
  const sql = await db();
  const [row] = await sql`select * from designer_checkout_sessions where paypal_order_id = ${orderId}`;
  if (!row) throw new PortalError("That checkout session wasn't found.", 404);
  if (row.status === "paid") {
    if (!row.job_id) throw new PortalError("This order was already paid but has no job on file -- contact staff.", 500);
    return { jobId: Number(row.job_id) };
  }

  const capture = await capturePaypalOrder(orderId);
  if (capture.status !== "COMPLETED") {
    await sql`update designer_checkout_sessions set status = 'failed' where id = ${row.id}`;
    throw new PortalError("PayPal didn't complete this payment. Try again.", 402);
  }

  const items = row.cart as CartItemInput[];
  const [pricing, colorOverrides] = await Promise.all([getDesignerPricing(), getDesignerProductColors()]);

  const name = str(row.customer_name).trim();
  const [firstName, ...rest] = name.split(/\s+/).filter(Boolean);
  const shippingAddress = {
    name: str(row.shipping_name) || name,
    line1: str(row.shipping_line1),
    line2: str(row.shipping_line2),
    city: str(row.shipping_city),
    state: str(row.shipping_state),
    zip: str(row.shipping_zip),
    country: str(row.shipping_country) || "US",
  };
  const billingAddress = {
    name: str(row.billing_name) || shippingAddress.name,
    line1: str(row.billing_line1),
    line2: str(row.billing_line2),
    city: str(row.billing_city),
    state: str(row.billing_state),
    zip: str(row.billing_zip),
    country: str(row.billing_country) || "US",
  };

  const customerId = await createCustomer({
    kind: "individual",
    companyName: "",
    firstName: firstName ?? "",
    lastName: rest.join(" "),
    billingAddress,
    shippingAddress,
    emails: [str(row.customer_email)],
    phone: str(row.customer_phone),
    pointOfContact: "",
    salesRepId: null,
    subscribed: false,
    inventoryHeld: false,
    active: true,
    paymentTerms: "due_on_receipt",
    notes: "Created automatically from an online self-checkout order.",
  });

  const lineItems: JobLineItemInput[] = [];
  const designLinks: string[] = [];
  const submittedArt: SubmittedArtUpload[] = [];
  let totalQuantity = 0;
  for (const item of items) {
    const { product, price } = await priceItem(pricing, item);
    const colors = colorOverrides[product.id] ?? product.colors;
    const color = colors.find((c) => c.id === item.colorId) ?? colors[0];
    const unitPrice = price.quantity > 0 ? Math.round((price.total / price.quantity) * 100) / 100 : 0;
    submittedArt.push(...extractSubmittedArt(item.design, product.name));
    for (const [size, raw] of Object.entries(item.quantities)) {
      const qty = Math.max(0, Math.floor(raw));
      if (qty < 1) continue;
      totalQuantity += qty;
      lineItems.push({
        itemName: product.name,
        description: "",
        color: color?.name ?? "",
        size,
        quantity: qty,
        unitPrice,
        taxable: false,
      });
    }
    try {
      const { token } = await saveDesignerDesign({
        email: str(row.customer_email),
        name,
        productId: product.id,
        colorId: item.colorId,
        design: item.design,
        quantities: item.quantities,
        rushId: item.rushId,
        priceCents: Math.round(price.total * 100),
      });
      designLinks.push(`${product.name} (${color?.name ?? ""}) -- ${siteUrl}/design/${token}`);
    } catch (error) {
      console.error("[designer-cart] couldn't save a design link for this order", error);
    }
  }

  const jobId = await createJob(
    {
      customerId,
      jobName: `Online Order -- ${new Date().toLocaleDateString("en-US")}`,
      contactName: name,
      inHandDate: "",
      goodsOrdered: false,
      poNumbers: "",
      decorationType: "Screen Print (online order)",
      quantity: totalQuantity,
      productionFacility: "",
      productionDate: "",
      salesOrderNumber: "",
      invoiceNumber: "",
      notes: "Placed and paid by the customer online through the design tool.",
      lineItems,
      taxRate: 0,
    },
    "Online checkout",
  );

  await sql`
    insert into job_payments (job_id, provider, paypal_order_id, status, amount, created_by, paid_at)
    values (${jobId}, 'paypal', ${orderId}, 'paid', ${Number(row.total_cents) / 100}, 'Online checkout', now())`;

  if (designLinks.length) {
    await addJobActivity(jobId, `Customer designs:\n${designLinks.join("\n")}`, "Online checkout");
  }

  if (submittedArt.length) {
    try {
      const folderId = await ensureJobArtFolder(jobId, "Online checkout");
      for (const art of submittedArt) {
        try {
          const blob = await put(`folder-files/${folderId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${art.fileName}`, art.buffer, {
            access: "public",
            contentType: art.contentType,
          });
          await addFolderFile(folderId, { fileName: art.fileName, url: blob.url, contentType: art.contentType, size: art.buffer.length }, "Online checkout");
        } catch (error) {
          console.error("[designer-cart] couldn't save one submitted-art file for this order", error);
        }
      }
    } catch (error) {
      console.error("[designer-cart] couldn't set up the submitted-art folder for this order", error);
    }
  }

  await sql`update designer_checkout_sessions set status = 'paid', job_id = ${jobId}, paid_at = now() where id = ${row.id}`;

  try {
    const job = await getJob(jobId);
    const orderLabel = job?.salesOrderNumber || `Job #${jobId}`;
    const rows = lineItems
      .map(
        (li) =>
          `<tr><td style="padding:4px 8px;border-bottom:1px solid #e5e7eb;">${escapeHtml(li.itemName)}${li.color ? ` — ${escapeHtml(li.color)}` : ""}</td>` +
          `<td style="padding:4px 8px;border-bottom:1px solid #e5e7eb;">${escapeHtml(li.size)}</td>` +
          `<td style="padding:4px 8px;border-bottom:1px solid #e5e7eb;text-align:right;">${li.quantity}</td>` +
          `<td style="padding:4px 8px;border-bottom:1px solid #e5e7eb;text-align:right;">${money.format(li.unitPrice * li.quantity)}</td></tr>`,
      )
      .join("");
    const html = `
      <p>Thanks${name ? `, ${escapeHtml(name)}` : ""}! Your order ${escapeHtml(orderLabel)} has been received and paid in full. We'll be in touch with next steps.</p>
      <table style="border-collapse:collapse;width:100%;max-width:480px;font-size:14px;">
        <thead><tr>
          <th style="padding:4px 8px;text-align:left;border-bottom:2px solid #1e293b;">Item</th>
          <th style="padding:4px 8px;text-align:left;border-bottom:2px solid #1e293b;">Size</th>
          <th style="padding:4px 8px;text-align:right;border-bottom:2px solid #1e293b;">Qty</th>
          <th style="padding:4px 8px;text-align:right;border-bottom:2px solid #1e293b;">Price</th>
        </tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr>
          <td colspan="3" style="padding:8px;text-align:right;font-weight:bold;">Total</td>
          <td style="padding:8px;text-align:right;font-weight:bold;">${money.format(Number(row.total_cents) / 100)}</td>
        </tr></tfoot>
      </table>`;
    await sendEmail({
      to: str(row.customer_email),
      from: await getEmailFrom("order_confirmation"),
      subject: `Your order is confirmed -- ${orderLabel}`,
      html,
    });
  } catch (error) {
    console.error("[designer-cart] confirmation email failed", error);
  }

  return { jobId };
}
