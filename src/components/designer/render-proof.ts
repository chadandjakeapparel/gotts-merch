import { sidePhotoUrl, uploadedPhotoKey, type PrintArea, type Product, type ProductColor, type ProductSide } from "@/lib/designer-catalog";

import { decorateElement } from "./decorate";
import { UNIT_WIDTH, type Design, type DesignEl } from "./design-state";
import { drawElement, elementSize, load } from "./draw-element";

/** Draws the same picture Stage shows (garment photo plus the design in its print area) onto a canvas. */

const SIZE = 1200;

export interface ProofSource {
  product: Product;
  color: ProductColor;
  design: Design;
  imageOverrides: Record<string, string>;
  printAreaOverrides: Record<string, PrintArea>;
}

async function drawGarment(ctx: CanvasRenderingContext2D, source: ProofSource, side: ProductSide) {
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

/** Where the print area falls on a square picture `size` pixels across. */
function printBox(source: ProofSource, side: ProductSide, size: number) {
  const area = source.printAreaOverrides[`${source.product.id}:${side.id}`] ?? side.printArea;
  const width = (area.width / 100) * size;
  return { left: (area.left / 100) * size, top: (area.top / 100) * size, width, height: (area.height / 100) * size, scale: width / UNIT_WIDTH };
}

/** A square part of the picture, by its center and half its width. */
interface View {
  x: number;
  y: number;
  half: number;
}

/** One decorated side. With a `view`, only that part is drawn, enlarged to fill the picture. */
export async function drawSide(source: ProofSource, side: ProductSide, elements: DesignEl[], view?: View) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  // The stage's light grey, so a white garment still stands out.
  ctx.fillStyle = "#eceef2";
  ctx.fillRect(0, 0, SIZE, SIZE);
  const zoom = view ? SIZE / (view.half * 2) : 1;
  if (view) ctx.setTransform(zoom, 0, 0, zoom, (view.half - view.x) * zoom, (view.half - view.y) * zoom);
  await drawGarment(ctx, source, side);

  const { left, top, width, height, scale } = printBox(source, side, SIZE);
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
      if (decoration === "Printed") await drawElement(ctx, el, scale * zoom);
      else {
        const made = await decorateElement(el, decoration, source.color.hex, scale * zoom);
        if (made) ctx.drawImage(made.canvas, -made.width / 2, -made.height / 2, made.width, made.height);
      }
    } catch (error) {
      console.error(error);
    }
    ctx.restore();
  }
  ctx.restore();
  return canvas;
}

/** The square around all the artwork on a side. */
async function artworkView(source: ProofSource, side: ProductSide, elements: DesignEl[]): Promise<View> {
  const { left, top, width, scale } = printBox(source, side, SIZE);
  const boxes = await Promise.all(
    elements.map(async (el) => {
      const size = await elementSize(el);
      const turn = (el.rotation * Math.PI) / 180;
      const cos = Math.abs(Math.cos(turn));
      const sin = Math.abs(Math.sin(turn));
      const halfW = ((size.width * cos + size.height * sin) / 2) * scale;
      const halfH = ((size.width * sin + size.height * cos) / 2) * scale;
      const x = left + el.x * scale;
      const y = top + el.y * scale;
      return { minX: x - halfW, maxX: x + halfW, minY: y - halfH, maxY: y + halfH };
    }),
  );
  const minX = Math.min(...boxes.map((b) => b.minX));
  const maxX = Math.max(...boxes.map((b) => b.maxX));
  const minY = Math.min(...boxes.map((b) => b.minY));
  const maxY = Math.max(...boxes.map((b) => b.maxY));
  const half = (Math.max(maxX - minX, maxY - minY) / 2) * 1.15;
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, half: Math.max(width * 0.08, Math.min(width * 0.75, half)) };
}

const toJpeg = (canvas: HTMLCanvasElement) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));

/** A zoomed picture of one side's artwork, so the stitching or engraving can be seen. */
export async function renderCloseUp(source: ProofSource, side: ProductSide): Promise<string | null> {
  const elements = source.design.sides[side.id] ?? [];
  if (!elements.length) return null;
  const canvas = await drawSide(source, side, elements, await artworkView(source, side, elements));
  return canvas?.toDataURL("image/jpeg", 0.92) ?? null;
}

/** Renders every decorated side and files it. Never interrupts the shopper. */
export async function uploadProofs(source: ProofSource, kind: "draft" | "cart" | "saved", key: string, email = ""): Promise<void> {
  try {
    const form = new FormData();
    for (const side of source.product.sides) {
      const elements = source.design.sides[side.id] ?? [];
      if (!elements.length) continue;
      const canvas = await drawSide(source, side, elements);
      const blob = canvas ? await toJpeg(canvas) : null;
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
