import { sidePhotoUrl, uploadedPhotoKey, type PrintArea, type Product, type ProductColor, type ProductSide } from "@/lib/designer-catalog";

import { decorateElement } from "./decorate";
import { UNIT_WIDTH, type Design, type DesignEl } from "./design-state";
import { drawElement, load } from "./draw-element";

/** Draws the same picture Stage shows (garment photo plus the design in its print area) onto a canvas. */

const SIZE = 1200;
const CLOSE_UP_SIZE = 2400;

export interface ProofSource {
  product: Product;
  color: ProductColor;
  design: Design;
  imageOverrides: Record<string, string>;
  printAreaOverrides: Record<string, PrintArea>;
}

async function drawGarment(ctx: CanvasRenderingContext2D, source: ProofSource, side: ProductSide, SIZE: number) {
  const { product, color, imageOverrides } = source;
  const candidates = [
    imageOverrides[uploadedPhotoKey(product.id, side, color.id)],
    sidePhotoUrl(side, color.id),
    side.image,
  ].filter((src): src is string => Boolean(src));
  let photo: HTMLImageElement | null = null;
  let used = "";
  for (const src of candidates) {
    photo = await load(src).catch(() => null);
    used = src;
    if (photo) break;
  }
  if (!photo) return;

  // Fit inside the square, as on screen.
  const ratio = (photo.naturalWidth || 1) / (photo.naturalHeight || 1);
  const width = ratio >= 1 ? SIZE : SIZE * ratio;
  const height = ratio >= 1 ? SIZE / ratio : SIZE;
  const layer = document.createElement("canvas");
  layer.width = layer.height = SIZE;
  const layerCtx = layer.getContext("2d", { willReadFrequently: true });
  if (!layerCtx) return;
  layerCtx.drawImage(photo, (SIZE - width) / 2, (SIZE - height) / 2, width, height);

  // The plain outline is white and gets multiplied by the garment color (Stage's tint filter).
  if (used === side.image) {
    const n = parseInt(color.hex.slice(1), 16);
    const tint = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    const pixels = layerCtx.getImageData(0, 0, SIZE, SIZE);
    for (let i = 0; i < pixels.data.length; i += 4) {
      for (let c = 0; c < 3; c++) pixels.data[i + c] = (pixels.data[i + c] * tint[c]) / 255;
    }
    layerCtx.putImageData(pixels, 0, 0);
  }
  ctx.drawImage(layer, 0, 0);
}

/** Where the design sits on the canvas, as its center and half-width/height in pixels. */
async function drawSide(source: ProofSource, side: ProductSide, elements: DesignEl[], size: number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  // The stage's light grey, so a white garment still stands out.
  ctx.fillStyle = "#eceef2";
  ctx.fillRect(0, 0, size, size);
  await drawGarment(ctx, source, side, size);

  const area = source.printAreaOverrides[`${source.product.id}:${side.id}`] ?? side.printArea;
  const left = (area.left / 100) * size;
  const top = (area.top / 100) * size;
  const width = (area.width / 100) * size;
  const height = (area.height / 100) * size;
  const scale = width / UNIT_WIDTH;
  const decoration = source.product.decoration ?? "Printed";
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, width, height);
  ctx.clip();
  ctx.translate(left, top);
  ctx.scale(scale, scale);
  for (const el of elements) {
    ctx.save();
    ctx.translate(el.x, el.y);
    ctx.rotate((el.rotation * Math.PI) / 180);
    // A picture that won't load leaves a gap rather than losing the whole proof.
    try {
      if (decoration === "Printed") await drawElement(ctx, el, scale);
      else {
        const made = await decorateElement(el, decoration, source.color.hex, scale);
        if (made) ctx.drawImage(made.canvas, -made.width / 2, -made.height / 2, made.width, made.height);
      }
    } catch (error) {
      console.error(error);
    }
    ctx.restore();
  }
  ctx.restore();

  // The box around the artwork, for the close-up.
  const xs = elements.map((el) => left + el.x * scale);
  const ys = elements.map((el) => top + el.y * scale);
  const reach = Math.max(...elements.map((el) => el.size * (el.type === "text" ? Math.max(1, el.text.length * 0.3) : 0.6))) * scale;
  const focus = {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
    half: Math.min(width, Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2 + reach),
  };
  return { canvas, focus };
}

const toJpeg = (canvas: HTMLCanvasElement) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));

/** A zoomed picture of one side's artwork, so the stitching or engraving can be seen. */
export async function renderCloseUp(source: ProofSource, side: ProductSide): Promise<string | null> {
  const elements = source.design.sides[side.id] ?? [];
  if (!elements.length) return null;
  const drawn = await drawSide(source, side, elements, CLOSE_UP_SIZE);
  if (!drawn) return null;
  const { canvas, focus } = drawn;
  const crop = document.createElement("canvas");
  crop.width = crop.height = 900;
  crop.getContext("2d")?.drawImage(canvas, focus.x - focus.half, focus.y - focus.half, focus.half * 2, focus.half * 2, 0, 0, 900, 900);
  return crop.toDataURL("image/jpeg", 0.92);
}

/** Renders every decorated side and files it. Never interrupts the shopper. */
export async function uploadProofs(source: ProofSource, kind: "draft" | "cart" | "saved", key: string, email = ""): Promise<void> {
  try {
    const form = new FormData();
    for (const side of source.product.sides) {
      const elements = source.design.sides[side.id] ?? [];
      if (!elements.length) continue;
      const drawn = await drawSide(source, side, elements, SIZE);
      const blob = drawn ? await toJpeg(drawn.canvas) : null;
      if (blob) form.append(`side:${side.id}`, blob, `${side.id}.jpg`);
    }
    if (![...form.keys()].length) return;
    form.append("kind", kind);
    form.append("key", key);
    form.append("email", email);
    form.append("productId", source.product.id);
    form.append("colorId", source.color.id);
    await fetch("/api/design-proofs", { method: "POST", body: form });
  } catch (error) {
    console.error("Couldn't save a proof", error);
  }
}
