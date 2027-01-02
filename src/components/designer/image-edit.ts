/**
 * Changes to a customer's picture made in the browser, with no AI: clearing a
 * plain background, swapping the colors of flat artwork and adding a border.
 * The drawing and lettering themselves are never redrawn.
 */

type Rgb = [number, number, number];

export type BorderStyle = "outline" | "circle" | "box";
export interface ImageEdit {
  removeBg: boolean;
  /** Also clear background color enclosed by the art, such as the middle of an O. */
  inside: boolean;
  swaps: Record<string, string>;
  border: { style: BorderStyle; color: string } | null;
}
export const NO_EDIT: ImageEdit = { removeBg: false, inside: false, swaps: {}, border: null };

/** A picture's pixel size, and where the middle of the original picture sits inside it. */
export interface Geometry {
  width: number;
  height: number;
  cx: number;
  cy: number;
}
export type Background = "plain" | "clear" | "busy";

const toRgb = (hex: string): Rgb => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
const toHex = (c: Rgb) => `#${c.map((n) => Math.round(n).toString(16).padStart(2, "0")).join("")}`;
const dist2 = (a: Rgb, b: Rgb) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

function blank(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return { canvas, ctx: canvas.getContext("2d", { willReadFrequently: true })! };
}
const pixels = (canvas: HTMLCanvasElement) => canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);

/** The picture on a canvas at the size changes are made at. */
async function open(src: string) {
  const img = new Image();
  // Stored artwork is on another host; without this the canvas can't be read.
  if (src.startsWith("http")) img.crossOrigin = "anonymous";
  img.src = src;
  await img.decode();
  const natural = Math.max(img.naturalWidth, img.naturalHeight) || 1;
  // Vector art has no pixels of its own, so it is drawn large.
  const scale = (src.startsWith("data:image/svg") ? 2048 : Math.min(natural, 3000)) / natural;
  const { canvas, ctx } = blank((img.naturalWidth || 1) * scale, (img.naturalHeight || 1) * scale);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** What sits behind the art: one plain color (returned), nothing at all, or something too busy to remove. */
function backgroundOf({ data, width, height }: ImageData): Rgb | "clear" | "busy" {
  const edge: number[] = [];
  for (let x = 0; x < width; x++) edge.push(x, (height - 1) * width + x);
  for (let y = 1; y < height - 1; y++) edge.push(y * width, y * width + width - 1);
  const buckets = new Map<number, { n: number; sum: Rgb }>();
  const opaque: Rgb[] = [];
  for (const p of edge) {
    if (data[p * 4 + 3]! < 200) continue;
    const c: Rgb = [data[p * 4]!, data[p * 4 + 1]!, data[p * 4 + 2]!];
    opaque.push(c);
    const key = ((c[0] >> 4) << 8) | ((c[1] >> 4) << 4) | (c[2] >> 4);
    const b = buckets.get(key) ?? { n: 0, sum: [0, 0, 0] as Rgb };
    b.n++;
    b.sum = [b.sum[0] + c[0], b.sum[1] + c[1], b.sum[2] + c[2]];
    buckets.set(key, b);
  }
  if (opaque.length < edge.length / 2) return "clear";
  const top = [...buckets.values()].sort((a, b) => b.n - a.n)[0]!;
  const color: Rgb = [top.sum[0] / top.n, top.sum[1] / top.n, top.sum[2] / top.n];
  return opaque.filter((c) => dist2(c, color) < 40 ** 2).length >= edge.length * 0.7 ? color : "busy";
}

/** Makes the background transparent: what connects to the edge, or with `inside` every patch of that color. */
function clearBackground(image: ImageData, bg: Rgb, inside: boolean) {
  const { data, width, height } = image;
  const total = width * height;
  const off = (p: number) => Math.sqrt(dist2([data[p * 4]!, data[p * 4 + 1]!, data[p * 4 + 2]!], bg));
  const SAME = 32;
  const DIFFERENT = 140;
  const gone = new Uint8Array(total);
  if (inside) {
    for (let p = 0; p < total; p++) if (off(p) <= SAME) gone[p] = 1;
  } else {
    const queue = new Int32Array(total);
    let end = 0;
    const visit = (p: number) => {
      if (!gone[p] && (data[p * 4 + 3]! < 16 || off(p) <= SAME)) {
        gone[p] = 1;
        queue[end++] = p;
      }
    };
    for (let x = 0; x < width; x++) {
      visit(x);
      visit(total - width + x);
    }
    for (let y = 0; y < height; y++) {
      visit(y * width);
      visit(y * width + width - 1);
    }
    for (let i = 0; i < end; i++) {
      const p = queue[i]!;
      if (p % width > 0) visit(p - 1);
      if (p % width < width - 1) visit(p + 1);
      if (p >= width) visit(p - width);
      if (p < total - width) visit(p + width);
    }
  }
  // The soft rim around the art is partly background: fade it and take the background tint out, so no halo is left.
  let rim = gone;
  for (let pass = 0; pass < 2; pass++) {
    const next = new Uint8Array(total);
    for (let p = 0; p < total; p++) {
      if (gone[p] || next[p]) continue;
      const x = p % width;
      if (!((x > 0 && rim[p - 1]) || (x < width - 1 && rim[p + 1]) || rim[p - width] || rim[p + width])) continue;
      const d = off(p);
      if (d >= DIFFERENT) continue;
      const a = Math.max(0.05, (d - SAME) / (DIFFERENT - SAME));
      for (let c = 0; c < 3; c++) data[p * 4 + c] = Math.max(0, Math.min(255, (data[p * 4 + c]! - (1 - a) * bg[c]!) / a));
      data[p * 4 + 3] = Math.round(data[p * 4 + 3]! * a);
      next[p] = 1;
    }
    rim = next;
  }
  for (let p = 0; p < total; p++) if (gone[p]) data[p * 4 + 3] = 0;
}

/** Shades closer than this count as the same ink. */
const SAME_INK = 56 ** 2;

/** The handful of inks a logo is made of, most used first. Empty for photos and shaded art, which can't be swapped cleanly. */
function flatColors(source: HTMLCanvasElement): string[] {
  const scale = Math.min(1, 300 / Math.max(source.width, source.height));
  const { canvas, ctx } = blank(source.width * scale, source.height * scale);
  // No smoothing, so shrinking doesn't invent in-between shades.
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const { data } = pixels(canvas);
  const buckets = new Map<number, { n: number; sum: Rgb }>();
  let solid = 0;
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, a] = [data[i]!, data[i + 1]!, data[i + 2]!, data[i + 3]!];
    if (a < 250) continue;
    solid++;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bucket = buckets.get(key) ?? { n: 0, sum: [0, 0, 0] as Rgb };
    bucket.n++;
    bucket.sum = [bucket.sum[0] + r, bucket.sum[1] + g, bucket.sum[2] + b];
    buckets.set(key, bucket);
  }
  const inks: { at: Rgb; n: number }[] = [];
  for (const { n, sum } of [...buckets.values()].sort((a, b) => b.n - a.n)) {
    const at: Rgb = [sum[0] / n, sum[1] / n, sum[2] / n];
    const ink = inks.find((k) => dist2(k.at, at) < SAME_INK);
    if (ink) ink.n += n;
    else inks.push({ at, n });
  }
  const main = inks.filter((k) => k.n >= solid * 0.015).sort((a, b) => b.n - a.n).slice(0, 6);
  const covered = main.reduce((total, k) => total + k.n, 0);
  return solid && covered >= solid * 0.85 ? main.map((k) => toHex(k.at)) : [];
}

/** Replaces each ink in `swaps`. `inks` is what flatColors found. */
function swapColors(image: ImageData, inks: string[], swaps: Record<string, string>) {
  const from = inks.map(toRgb);
  const shift = inks.map((hex, i) => {
    const to = toRgb(swaps[hex] ?? hex);
    return [to[0] - from[i]![0], to[1] - from[i]![1], to[2] - from[i]![2]] as Rgb;
  });

  function change(p: Rgb): Rgb {
    let near = 0;
    for (let i = 1; i < from.length; i++) if (dist2(p, from[i]!) < dist2(p, from[near]!)) near = i;
    const a = from[near]!;
    let best = dist2(p, a);
    let other = near;
    let mix = 0;
    // A soft edge between two inks is part of each, so it moves with both and no fringe is left.
    for (let i = 0; i < from.length; i++) {
      if (i === near) continue;
      const b = from[i]!;
      const span = dist2(a, b) || 1;
      const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1]) + (p[2] - a[2]) * (b[2] - a[2])) / span));
      const miss = dist2(p, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])]);
      if (miss < best) [best, other, mix] = [miss, i, t];
    }
    const s = shift[near]!;
    const s2 = shift[other]!;
    return [p[0] + s[0] * (1 - mix) + s2[0] * mix, p[1] + s[1] * (1 - mix) + s2[1] * mix, p[2] + s[2] * (1 - mix) + s2[2] * mix];
  }

  // Flat art repeats the same few values, so each is worked out once.
  const done = new Map<number, Rgb>();
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const key = (d[i]! << 16) | (d[i + 1]! << 8) | d[i + 2]!;
    let out = done.get(key);
    if (!out) {
      out = change([d[i]!, d[i + 1]!, d[i + 2]!]);
      done.set(key, out);
    }
    d[i] = out[0];
    d[i + 1] = out[1];
    d[i + 2] = out[2];
  }
}

/** A new canvas with the art inside a border, trimmed to fit. */
export function addBorder(art: HTMLCanvasElement, { style, color }: { style: BorderStyle; color: string }) {
  const { data, width, height } = pixels(art);
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3]! <= 24) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const line = Math.max(2, Math.round(Math.max(w, h) * 0.028));
  const done = (canvas: HTMLCanvasElement, ox: number, oy: number) => ({
    canvas,
    // Where the original picture's middle ended up, so the art doesn't move on the product.
    cx: width / 2 - x0 + ox,
    cy: height / 2 - y0 + oy,
  });
  const place = (ctx: CanvasRenderingContext2D, source: HTMLCanvasElement, ox: number, oy: number) =>
    ctx.drawImage(source, x0, y0, w, h, ox, oy, w, h);

  if (style === "outline") {
    const pad = line + 2;
    const shape = blank(w, h);
    place(shape.ctx, art, 0, 0);
    shape.ctx.globalCompositeOperation = "source-in";
    shape.ctx.fillStyle = color;
    shape.ctx.fillRect(0, 0, w, h);
    const { canvas, ctx } = blank(w + pad * 2, h + pad * 2);
    // The art's own silhouette, nudged every way, leaves an even rim around its shape.
    for (const reach of [line, line * 0.66, line * 0.33]) {
      for (let i = 0; i < 48; i++) {
        const angle = (i / 48) * Math.PI * 2;
        ctx.drawImage(shape.canvas, pad + Math.cos(angle) * reach, pad + Math.sin(angle) * reach);
      }
    }
    place(ctx, art, pad, pad);
    return done(canvas, pad, pad);
  }

  if (style === "circle") {
    const mx = (x0 + x1 + 1) / 2;
    const my = (y0 + y1 + 1) / 2;
    let far = 0;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (data[(y * width + x) * 4 + 3]! > 24) far = Math.max(far, (x + 0.5 - mx) ** 2 + (y + 0.5 - my) ** 2);
      }
    }
    const radius = Math.sqrt(far) + line * 1.5;
    const side = Math.ceil((radius + line / 2) * 2 + 4);
    const { canvas, ctx } = blank(side, side);
    const ox = Math.round(side / 2 - (mx - x0));
    const oy = Math.round(side / 2 - (my - y0));
    place(ctx, art, ox, oy);
    ctx.strokeStyle = color;
    ctx.lineWidth = line;
    ctx.beginPath();
    ctx.arc(side / 2, side / 2, radius, 0, Math.PI * 2);
    ctx.stroke();
    return done(canvas, ox, oy);
  }

  const pad = line * 2 + 2;
  const { canvas, ctx } = blank(w + pad * 2, h + pad * 2);
  place(ctx, art, pad, pad);
  ctx.strokeStyle = color;
  ctx.lineWidth = line;
  ctx.beginPath();
  ctx.roundRect(line / 2 + 2, line / 2 + 2, canvas.width - line - 4, canvas.height - line - 4, line * 2);
  ctx.stroke();
  return done(canvas, pad, pad);
}

/** The picture with its background cleared if asked, before colors or a border. */
async function prepare(src: string, edit: ImageEdit) {
  const canvas = await open(src);
  const image = pixels(canvas);
  const found = backgroundOf(image);
  const background: Background = typeof found === "string" ? found : "plain";
  if (edit.removeBg && typeof found !== "string") {
    clearBackground(image, found, edit.inside);
    canvas.getContext("2d")!.putImageData(image, 0, 0);
  }
  return { canvas, background };
}

/** The colors in a picture, as a person would count them. Empty for photos and shaded art. */
export const inkColors = async (src: string) => flatColors(await open(src));

/** What can be done with a picture, given the changes already chosen. */
export async function inspect(src: string, edit: ImageEdit) {
  const { canvas, background } = await prepare(src, edit);
  return { background, inks: flatColors(canvas), width: canvas.width, height: canvas.height };
}

/** The original with every chosen change, as a PNG. With no changes it is the original itself. */
export async function render(src: string, edit: ImageEdit): Promise<Geometry & { src: string }> {
  const prepared = await prepare(src, edit);
  let { canvas } = prepared;
  const { width, height } = canvas;
  const untouched = { src, width, height, cx: width / 2, cy: height / 2 };
  const swapped = Object.keys(edit.swaps).length > 0;
  if (!edit.removeBg && !swapped && !edit.border) return untouched;
  if (swapped) {
    const inks = flatColors(canvas);
    const image = pixels(canvas);
    swapColors(image, inks, edit.swaps);
    canvas.getContext("2d")!.putImageData(image, 0, 0);
  }
  let { cx, cy } = untouched;
  if (edit.border) {
    const framed = addBorder(canvas, edit.border);
    if (!framed) throw new Error("Nothing left to put a border around.");
    ({ canvas, cx, cy } = framed);
  }
  return { src: canvas.toDataURL("image/png"), width: canvas.width, height: canvas.height, cx, cy };
}
