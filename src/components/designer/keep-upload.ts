import { upload } from "@vercel/blob/client";

/** Keeps a copy of the shopper's original image. Never interrupts them -- the design uses their local copy. */
export async function keepUpload(file: File): Promise<void> {
  try {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(-60) || "image";
    const blob = await upload(`designer-uploads/${safeName}`, file, {
      access: "public",
      handleUploadUrl: "/api/design-uploads",
      contentType: file.type,
    });
    await fetch("/api/design-uploads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "file", url: blob.url, name: file.name }),
    });
  } catch (error) {
    console.error("Couldn't keep a copy of the upload", error);
  }
}
