import { upload } from "@vercel/blob/client";
import type { Design } from "./design-state";

/**
 * A saved design or cart holds its images inline, but hosting refuses requests
 * over about 4.5 MB and the browser's cart storage is about as small. Before a
 * design is sent or stored, each large image is swapped for a link to a stored copy.
 */

const INLINE_MAX_CHARS = 200_000;
const stored = new Map<string, string>();

async function store(dataUrl: string, name: string): Promise<string> {
  const known = stored.get(dataUrl);
  if (known) return known;
  const file = await (await fetch(dataUrl)).blob();
  const safeName = name.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(-60) || "image";
  const { url } = await upload(`designer-art/${safeName}`, file, {
    access: "public",
    handleUploadUrl: "/api/design-uploads",
    contentType: file.type,
  });
  stored.set(dataUrl, url);
  return url;
}

export async function slimDesign(design: Design): Promise<Design> {
  const sides: Design["sides"] = { ...design.sides };
  try {
    for (const sideId of Object.keys(design.sides) as (keyof Design["sides"])[]) {
      sides[sideId] = await Promise.all(
        design.sides[sideId].map(async (el) =>
          el.type === "image" && el.src.startsWith("data:") && el.src.length > INLINE_MAX_CHARS
            ? { ...el, src: await store(el.src, el.name || "image") }
            : el,
        ),
      );
    }
  } catch (error) {
    console.error("Couldn't store the design's images", error);
    throw new Error("We couldn't upload your image. Check your connection and try again.");
  }
  return { ...design, sides };
}
