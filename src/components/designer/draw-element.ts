import { createElement } from "react";

import { ART } from "./art";
import type { ArtEl, DesignEl } from "./design-state";
import { addBorder } from "./image-edit";
import { fontOf, isFancy, renderText, textBox } from "./text-art";

/** Puts design elements on a canvas, for proofs and for the decoration previews. */

export function load(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // Stored photos and artwork are on another host; without this the canvas can't be exported.
    if (src.startsWith("http")) img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Couldn't load ${src.slice(0, 80)}`));
    img.src = src;
  });
}

/** Clip art with its border if it has one. `width` and `height` are in print-area units, larger than the art when framed. */
export async function renderArt(el: ArtEl, scale: number) {
  const Icon = ART.find((a) => a.id === el.art)?.icon;
  if (!Icon) return null;
  const { renderToStaticMarkup } = await import("react-dom/server");
  const pixels = Math.max(1, Math.round(el.size * scale));
  const svg = renderToStaticMarkup(createElement(Icon, { color: el.color, width: pixels, height: pixels, xmlns: "http://www.w3.org/2000/svg" }));
  const img = await load(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  const plain = document.createElement("canvas");
  plain.width = plain.height = pixels;
  plain.getContext("2d", { willReadFrequently: true })?.drawImage(img, 0, 0, pixels, pixels);
  const canvas = (el.border && addBorder(plain, el.border)?.canvas) || plain;
  return { canvas, width: (canvas.width / pixels) * el.size, height: (canvas.height / pixels) * el.size };
}

/** One element, centred on the origin, in print-area units. `scale` is how many pixels a unit ends up as. */
export async function drawElement(ctx: CanvasRenderingContext2D, el: DesignEl, scale: number) {
  if (el.type === "text") {
    const font = fontOf(el);
    await document.fonts.load(font, el.text).catch(() => {});
    if (isFancy(el)) {
      const made = renderText(el, scale);
      ctx.drawImage(made.canvas, -made.width / 2, -made.height / 2, made.width, made.height);
      return;
    }
    ctx.font = font;
    ctx.fillStyle = el.color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const lines = el.text.split("\n");
    lines.forEach((line, i) => ctx.fillText(line, 0, (i - (lines.length - 1) / 2) * el.size * 1.1));
    return;
  }
  if (el.type === "art") {
    const made = await renderArt(el, scale);
    if (made) ctx.drawImage(made.canvas, -made.width / 2, -made.height / 2, made.width, made.height);
    return;
  }
  const img = await load(el.src);
  ctx.drawImage(img, -el.size / 2, -el.size / el.aspect / 2, el.size, el.size / el.aspect);
}

/** An element's width and height in print-area units. */
export async function elementSize(el: DesignEl): Promise<{ width: number; height: number }> {
  if (el.type === "art") return (el.border && (await renderArt(el, 1))) || { width: el.size, height: el.size };
  if (el.type === "image") return { width: el.size, height: el.size / el.aspect };
  const font = fontOf(el);
  await document.fonts.load(font, el.text).catch(() => {});
  if (isFancy(el)) return textBox(el);
  const ctx = document.createElement("canvas").getContext("2d");
  const lines = el.text.split("\n");
  if (ctx) ctx.font = font;
  const width = Math.max(1, ...lines.map((line) => ctx?.measureText(line).width ?? line.length * el.size * 0.6));
  return { width, height: lines.length * el.size * 1.1 };
}
