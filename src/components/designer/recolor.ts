/**
 * Swapping the colors of flat artwork (logos) in the browser, with no AI: the
 * drawing and lettering stay exactly as they are and only the ink changes.
 */

type Rgb = [number, number, number];

const toRgb = (hex: string): Rgb => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
const toHex = (c: Rgb) => `#${c.map((n) => Math.round(n).toString(16).padStart(2, "0")).join("")}`;
const dist2 = (a: Rgb, b: Rgb) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/** Shades closer than this count as the same ink. */
const SAME_INK = 56 ** 2;

async function draw(src: string, side: (natural: number) => number, smooth: boolean) {
  const img = new Image();
  // Stored artwork is on another host; without this the canvas can't be read.
  if (src.startsWith("http")) img.crossOrigin = "anonymous";
  img.src = src;
  await img.decode();
  const natural = Math.max(img.naturalWidth, img.naturalHeight) || 1;
  const scale = side(natural) / natural;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
  canvas.height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = smooth;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return { canvas, ctx, image: ctx.getImageData(0, 0, canvas.width, canvas.height) };
}

/** The handful of inks a logo is made of, most used first. Empty for photos and shaded art, which can't be swapped cleanly. */
export async function flatColors(src: string): Promise<string[]> {
  // No smoothing, so shrinking doesn't invent in-between shades.
  const { image } = await draw(src, (n) => Math.min(n, 300), false);
  const buckets = new Map<number, { n: number; sum: Rgb }>();
  let solid = 0;
  for (let i = 0; i < image.data.length; i += 4) {
    const [r, g, b, a] = [image.data[i]!, image.data[i + 1]!, image.data[i + 2]!, image.data[i + 3]!];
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

/** A copy of the art with each ink in `swaps` replaced. `inks` is what flatColors found. Returns a PNG data URL. */
export async function recolor(src: string, inks: string[], swaps: Record<string, string>): Promise<string> {
  // Vector art has no pixels of its own, so it is drawn large.
  const vector = src.startsWith("data:image/svg");
  const { canvas, ctx, image } = await draw(src, (n) => (vector ? 2048 : Math.min(n, 3000)), true);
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
      const off = dist2(p, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])]);
      if (off < best) [best, other, mix] = [off, i, t];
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
  ctx.putImageData(image, 0, 0);
  return canvas.toDataURL("image/png");
}
