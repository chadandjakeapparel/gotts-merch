/**
 * For display only (not pricing -- photos are always charged as full-color
 * prints, see countInkColors): samples an uploaded image's pixels to show
 * roughly what colors it contains, so customers can see what's actually in
 * their design instead of just a generic "full-color photo" label.
 */
export function extractImageColors(src: string, maxColors = 6): Promise<string[]> {
  return new Promise((resolve) => {
    const img = new Image();
    // Stored artwork is on another host; without this the canvas can't be read.
    if (src.startsWith("http")) img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const size = 80;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve([]);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);
        const buckets = new Map<string, number>();
        for (let i = 0; i < data.length; i += 4) {
          const alpha = data[i + 3];
          if (alpha < 128) continue;
          // Quantize so near-identical pixels collapse into one swatch.
          const r = Math.min(224, Math.round(data[i] / 32) * 32);
          const g = Math.min(224, Math.round(data[i + 1] / 32) * 32);
          const b = Math.min(224, Math.round(data[i + 2] / 32) * 32);
          const hex = `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
          buckets.set(hex, (buckets.get(hex) ?? 0) + 1);
        }
        const ranked = [...buckets.entries()].sort((a, b) => b[1] - a[1]).map(([hex]) => hex);
        resolve(ranked.slice(0, maxColors));
      } catch {
        // Tainted canvas (e.g. an SVG with external references) -- not worth failing over.
        resolve([]);
      }
    };
    img.onerror = () => resolve([]);
    img.src = src;
  });
}
