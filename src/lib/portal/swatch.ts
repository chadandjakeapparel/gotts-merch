const FALLBACK = "#cccccc";

/** A garment's color, read from the chest area of its product photo (the median, so a logo or a crease doesn't skew it). */
export async function swatchFromPhoto(image: Buffer): Promise<string> {
  try {
    // Loaded here, not at the top: pages that only list photos must never depend on it.
    const { default: sharp } = await import("sharp");
    const size = 200;
    const { data, info } = await sharp(image)
      .rotate()
      .flatten({ background: "#ffffff" })
      .toColourspace("srgb")
      .resize(size, size, { fit: "fill" })
      .raw()
      .toBuffer({ resolveWithObject: true });
    const channels: [number[], number[], number[]] = [[], [], []];
    for (let y = 80; y < 120; y++) {
      for (let x = 84; x < 116; x++) {
        const at = (y * size + x) * info.channels;
        channels.forEach((values, i) => values.push(data[at + i] ?? 0));
      }
    }
    const median = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
    return `#${channels.map((v) => median(v).toString(16).padStart(2, "0")).join("")}`;
  } catch (error) {
    console.error("[swatch] couldn't read a color from the photo", error);
    return FALLBACK;
  }
}
