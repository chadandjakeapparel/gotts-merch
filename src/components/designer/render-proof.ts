import { createElement } from "react";

import { sidePhotoUrl, uploadedPhotoKey, type PrintArea, type Product, type ProductColor, type ProductSide } from "@/lib/designer-catalog";

import { ART } from "./art";
import { UNIT_WIDTH, type Design, type DesignEl } from "./design-state";

/** Draws the same picture Stage shows (garment photo plus the design in its print area) onto a canvas. */

const SIZE = 1200;

export interface ProofSource {
  product: Product;
  color: ProductColor;
  design: Design;
  imageOverrides: Record<string, string>;
  printAreaOverrides: Record<string, PrintArea>;
}

function load(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // Stored photos and artwork are on another host; without this the canvas can't be exported.
    if (src.startsWith("http")) img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Couldn't load ${src.slice(0, 80)}`));
    img.src = src;
  });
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

/** One element, centred on the origin, in print-area units. */
async function drawElement(ctx: CanvasRenderingContext2D, el: DesignEl, scale: number) {
  if (el.type === "text") {
    const font = `${el.italic ? "italic " : ""}${el.bold ? 700 : 400} ${el.size}px "${el.font}", sans-serif`;
    await document.fonts.load(font, el.text).catch(() => {});
    ctx.font = font;
    ctx.fillStyle = el.color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const lines = el.text.split("\n");
    lines.forEach((line, i) => ctx.fillText(line, 0, (i - (lines.length - 1) / 2) * el.size * 1.1));
    return;
  }
  if (el.type === "art") {
    const Icon = ART.find((a) => a.id === el.art)?.icon;
    if (!Icon) return;
    const { renderToStaticMarkup } = await import("react-dom/server");
    const pixels = Math.max(1, Math.round(el.size * scale));
    const svg = renderToStaticMarkup(createElement(Icon, { color: el.color, width: pixels, height: pixels, xmlns: "http://www.w3.org/2000/svg" }));
    const img = await load(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    ctx.drawImage(img, -el.size / 2, -el.size / 2, el.size, el.size);
    return;
  }
  const img = await load(el.src);
  ctx.drawImage(img, -el.size / 2, -el.size / el.aspect / 2, el.size, el.size / el.aspect);
}

async function renderSide(source: ProofSource, side: ProductSide, elements: DesignEl[]): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  // The stage's light grey, so a white garment still stands out.
  ctx.fillStyle = "#eceef2";
  ctx.fillRect(0, 0, SIZE, SIZE);
  await drawGarment(ctx, source, side);

  const area = source.printAreaOverrides[`${source.product.id}:${side.id}`] ?? side.printArea;
  const left = (area.left / 100) * SIZE;
  const top = (area.top / 100) * SIZE;
  const width = (area.width / 100) * SIZE;
  const height = (area.height / 100) * SIZE;
  const scale = width / UNIT_WIDTH;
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
    await drawElement(ctx, el, scale).catch((error) => console.error(error));
    ctx.restore();
  }
  ctx.restore();
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
}

/** Renders every decorated side and files it. Never interrupts the shopper. */
export async function uploadProofs(source: ProofSource, kind: "draft" | "cart" | "saved", key: string, email = ""): Promise<void> {
  try {
    const form = new FormData();
    for (const side of source.product.sides) {
      const elements = source.design.sides[side.id] ?? [];
      if (!elements.length) continue;
      const blob = await renderSide(source, side, elements);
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
