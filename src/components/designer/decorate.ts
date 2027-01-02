import type { Decoration } from "@/lib/designer-catalog";

import type { DesignEl } from "./design-state";
import { drawElement, elementSize } from "./draw-element";

/**
 * Makes artwork look the way it will be applied. Printed art is drawn as it
 * is; embroidery gets thread, raised edges and a shadow; embossing is pressed
 * up out of the material itself; engraving is cut into it. These are visual
 * likenesses for the shopper, not stitch or die files.
 */

type Rgb = [number, number, number];

const hexToRgb = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const luma = (r: number, g: number, b: number) => (0.299 * r + 0.587 * g + 0.114 * b) / 255;
const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
/** A repeatable pseudo-random number from 0 to 1, so a design looks the same every time it is drawn. */
const noise = (a: number, b: number) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

function blur(values: Float32Array, w: number, h: number, radius: number): Float32Array {
  const pass = (src: Float32Array, step: number, length: number, lines: number, lineStep: number) => {
    const out = new Float32Array(src.length);
    for (let l = 0; l < lines; l++) {
      const start = l * lineStep;
      let sum = 0;
      for (let i = -radius; i <= radius; i++) if (i >= 0 && i < length) sum += src[start + i * step]!;
      for (let i = 0; i < length; i++) {
        out[start + i * step] = sum / (radius * 2 + 1);
        if (i + radius + 1 < length) sum += src[start + (i + radius + 1) * step]!;
        if (i - radius >= 0) sum -= src[start + (i - radius) * step]!;
      }
    }
    return out;
  };
  return pass(pass(values, 1, w, h, w), w, h, w, 1);
}

interface Look {
  decoration: Exclude<Decoration, "Printed">;
  garment: Rgb;
  /** Thread width in pixels; other textures scale from it. */
  thread: number;
  /** Flattens photos into a few thread colors. */
  posterize: boolean;
}

/**
 * Which way each part of the artwork runs, as one of eight angles, or -1 in the
 * middle of wide shapes where there's no direction to follow.
 */
function strokeAngles(alpha: Float32Array, w: number, h: number, thread: number): Int8Array {
  const soft = blur(alpha, w, h, Math.max(1, Math.round(thread * 0.4)));
  const xx = new Float32Array(w * h);
  const yy = new Float32Array(w * h);
  const xy = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const gx = soft[p + 1]! - soft[p - 1]!;
      const gy = soft[p + w]! - soft[p - w]!;
      xx[p] = gx * gx;
      yy[p] = gy * gy;
      xy[p] = gx * gy;
    }
  }
  const radius = Math.max(2, Math.round(thread * 1.3));
  const sxx = blur(xx, w, h, radius);
  const syy = blur(yy, w, h, radius);
  const sxy = blur(xy, w, h, radius);
  const angles = new Int8Array(w * h);
  for (let p = 0; p < angles.length; p++) {
    const strength = sxx[p]! + syy[p]!;
    angles[p] = strength < 0.002 ? -1 : (Math.round(Math.atan2(2 * sxy[p]!, sxx[p]! - syy[p]!) / 2 / (Math.PI / 8)) + 8) % 8;
  }
  return angles;
}

function transform(art: ImageData, { decoration, garment, thread, posterize }: Look): ImageData {
  const { width: w, height: h, data } = art;
  const out = new ImageData(w, h);
  const alpha = new Float32Array(w * h);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3]! / 255;
  const stitched = decoration === "Embroidered";
  const radius = Math.max(1, Math.round(thread * (stitched ? 0.5 : 0.3)));
  const soft = blur(stitched ? blur(alpha, w, h, radius) : alpha, w, h, radius);
  const angles = stitched ? strokeAngles(alpha, w, h, thread) : null;
  const at = (f: Float32Array, x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : f[y * w + x]!);
  const dark = luma(...garment) < 0.4;
  const off = Math.max(1, Math.round(thread * (stitched ? 0.45 : 0.3)));

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const i = p * 4;
      const a = alpha[p]!;
      // How much this spot faces a light from the upper left, from -1 to 1.
      const slope = (at(soft, x + off, y + off) - at(soft, x - off, y - off)) * 1.4;
      const facing = Math.max(-1, Math.min(1, slope));

      if (stitched) {
        const shadow = at(soft, x - off, y - off) * 0.38;
        if (a < 0.02 && shadow < 0.02) continue;
        let r = data[i]!, g = data[i + 1]!, b = data[i + 2]!;
        if (posterize) [r, g, b] = [r, g, b].map((v) => Math.round(v / 51) * 51) as Rgb;
        const bin = angles![p]!;
        // Narrow strokes get satin stitch running across them; wide areas get rows of fill, angled by color.
        const fill = [0.8, -0.8, 0.25][Math.floor(noise(Math.round(r / 64), Math.round(g / 64) * 7 + Math.round(b / 64)) * 3)]!;
        const angle = bin < 0 ? fill : (bin * Math.PI) / 8 + Math.PI / 2;
        const across = x * Math.cos(angle) + y * Math.sin(angle);
        const along = -x * Math.sin(angle) + y * Math.cos(angle);
        const row = Math.floor(across / thread);
        const round = Math.sin(Math.PI * (across / thread - row));
        const stitch = along / (thread * 4) + noise(row, 3);
        const knot = bin < 0 && stitch - Math.floor(stitch) < 0.1 ? 0.7 : 1;
        const shade = (0.64 + 0.44 * round) * knot * (0.9 + 0.2 * noise(row, bin)) * (1 + facing * 0.4);
        const sheen = Math.pow(round, 4) * 38 + Math.max(0, facing) * 30 - 16;
        // Even black thread catches some light; other colors stay true, for brand colors' sake.
        const lift = Math.max(0, 1 - luma(r, g, b) * 5) * 40;
        [r, g, b] = [r + lift, g + lift, b + lift];
        // Thread ends make the outline slightly ragged.
        const edge = soft[p]! < 0.8 ? a * (0.45 + 0.55 * Math.min(1, round + noise(row, Math.floor(along / thread)) * 0.6)) : a;
        const total = edge + shadow * (1 - edge);
        if (total <= 0) continue;
        out.data[i] = (clamp(r * shade + sheen) * edge) / total;
        out.data[i + 1] = (clamp(g * shade + sheen) * edge) / total;
        out.data[i + 2] = (clamp(b * shade + sheen) * edge) / total;
        out.data[i + 3] = total * 255;
      } else if (decoration === "Embossed") {
        const cast = at(soft, x - off * 2, y - off * 2) * (1 - a) * 0.5;
        const relief = Math.max(-1, Math.min(1, facing * 1.8));
        const cover = Math.max(a, cast, Math.min(1, Math.abs(relief) * 1.5));
        if (cover < 0.02) continue;
        // The raised face is the material itself, a touch off its flat color.
        const face = a * (dark ? 0.1 : -0.07);
        const lift = relief > 0 ? relief * (dark ? 0.4 : 1) : 0;
        const sink = relief < 0 ? 1 + relief * (dark ? 0.75 : 0.36) : 1;
        const inShadow = a < 0.02 && Math.abs(relief) < 0.05;
        const grain = (noise(x, y) - 0.5) * 9;
        for (let c = 0; c < 3; c++) {
          const base = garment[c]! + (face > 0 ? (255 - garment[c]!) * face : garment[c]! * face) + grain;
          out.data[i + c] = inShadow ? garment[c]! * 0.35 : clamp((base + (255 - base) * lift) * sink);
        }
        out.data[i + 3] = cover * 255;
      } else {
        if (a < 0.02) continue;
        // Lighter artwork cuts more shallowly, but never vanishes.
        const depth = a * (0.65 + 0.35 * (1 - luma(data[i]!, data[i + 1]!, data[i + 2]!)));
        const grain = (noise(x, y) - 0.5) * 22 + (noise(3, y) - 0.5) * 8;
        // Cut edges catch light on the far side, the opposite of a raised mark.
        const bevel = -facing * 105;
        const sweep = Math.sin((x + y) / (thread * 9)) * 9;
        for (let c = 0; c < 3; c++) {
          const cut = dark ? garment[c]! + (205 - garment[c]!) * 0.75 : garment[c]! * 0.68;
          out.data[i + c] = clamp(cut + grain + sweep + bevel);
        }
        out.data[i + 3] = depth * 255;
      }
    }
  }
  return out;
}

/** A logo saved on a white box would be stitched without the box, so clear white that reaches the edges. */
function dropWhiteBackground(art: ImageData, box: { left: number; top: number; right: number; bottom: number }) {
  const { width: w, data } = art;
  const white = (p: number) => data[p * 4 + 3]! > 200 && data[p * 4]! > 236 && data[p * 4 + 1]! > 236 && data[p * 4 + 2]! > 236;
  const { left, top, right, bottom } = box;
  const corners = [[left, top], [right, top], [left, bottom], [right, bottom]];
  if (!corners.every(([x, y]) => white(y! * w + x!))) return;
  const queue = corners.map(([x, y]) => y! * w + x!);
  const seen = new Uint8Array(art.width * art.height);
  while (queue.length) {
    const p = queue.pop()!;
    const x = p % w;
    const y = (p - x) / w;
    // The outermost ring of a picture is often half-transparent from scaling, so reach one pixel past it.
    if (seen[p] || x < left - 2 || x > right + 2 || y < top - 2 || y > bottom + 2) continue;
    seen[p] = 1;
    if (!white(p) && !(x < left || x > right || y < top || y > bottom)) continue;
    data[p * 4 + 3] = 0;
    queue.push(p - 1, p + 1, p - w, p + w);
  }
  // Take the pale rim left where the art blended into the white.
  for (let pass = 0; pass < 2; pass++) {
    const rim: number[] = [];
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const p = y * w + x;
        const pale = data[p * 4 + 3]! > 0 && luma(data[p * 4]!, data[p * 4 + 1]!, data[p * 4 + 2]!) > 0.6;
        if (pale && [p - 1, p + 1, p - w, p + w].some((n) => seen[n] && data[n * 4 + 3] === 0)) rim.push(p);
      }
    }
    for (const p of rim) {
      data[p * 4 + 3] = 0;
      seen[p] = 1;
    }
  }
}

export interface Decorated {
  canvas: HTMLCanvasElement;
  /** Size in print-area units, including room for shadows. */
  width: number;
  height: number;
}

/** One element as it would look applied, centred in its own canvas. `px` is canvas pixels per print-area unit. */
export async function decorateElement(
  el: DesignEl,
  decoration: Exclude<Decoration, "Printed">,
  garmentHex: string,
  px: number,
): Promise<Decorated | null> {
  const box = await elementSize(el);
  const pad = Math.max(16, el.size * 0.08, 8 / px);
  const width = box.width + pad * 2;
  const height = box.height + pad * 2;
  const scale = Math.min(px, 1800 / width, 1800 / height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(width * scale));
  canvas.height = Math.max(1, Math.ceil(height * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.scale(scale, scale);
  await drawElement(ctx, el, scale);
  const art = ctx.getImageData(0, 0, canvas.width, canvas.height);
  // Rotation happens afterwards, so the picture is still square to the canvas here.
  if (el.type === "image") {
    const halfW = (box.width * scale) / 2;
    const halfH = (box.height * scale) / 2;
    dropWhiteBackground(art, {
      left: Math.ceil(canvas.width / 2 - halfW) + 1,
      right: Math.floor(canvas.width / 2 + halfW) - 2,
      top: Math.ceil(canvas.height / 2 - halfH) + 1,
      bottom: Math.floor(canvas.height / 2 + halfH) - 2,
    });
  }
  const thread = Math.max(4.5, 8 * scale);
  ctx.putImageData(transform(art, { decoration, garment: hexToRgb(garmentHex), thread, posterize: el.type === "image" }), 0, 0);
  return { canvas, width: canvas.width / scale, height: canvas.height / scale };
}
