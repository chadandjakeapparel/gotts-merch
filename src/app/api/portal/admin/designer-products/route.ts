import { put } from "@vercel/blob";
import { handle, PortalError, readJson, text } from "@/lib/portal/http";
import { deleteDesignerProductImage, setDesignerProductImage } from "@/lib/portal/designer-products";
import { readUploadForm } from "@/lib/staged-upload";

const MAX_BYTES = 8 * 1024 * 1024;
const ALLOWED_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export async function POST(request: Request) {
  return handle(request, { staff: true, area: "designer-products" }, async ({ user }) => {
    const formData = await readUploadForm(request);
    const file = formData.get("file");
    const productId = text(formData.get("productId"), 40);
    const side = text(formData.get("side"), 20);
    const colorId = text(formData.get("colorId"), 40);
    if (!(file instanceof File)) throw new PortalError("No file provided.");

    const extension = ALLOWED_TYPES[file.type];
    if (!extension) throw new PortalError("Use a JPG, PNG, or WEBP image.");
    if (file.size > MAX_BYTES) throw new PortalError("Image is too large (max 8MB).");

    const blob = await put(`designer-products/${productId}-${side}-${colorId}-${Date.now()}.${extension}`, file, {
      access: "public",
      contentType: file.type,
    });
    const { key } = await setDesignerProductImage(productId, side, colorId, blob.url, file.size, user.name || user.email);
    return { key, url: blob.url };
  });
}

export async function DELETE(request: Request) {
  return handle(request, { staff: true, area: "designer-products" }, async () => {
    const body = await readJson(request);
    const productId = text(body.productId, 40);
    const side = text(body.side, 20);
    const colorId = text(body.colorId, 40);
    await deleteDesignerProductImage(productId, side, colorId);
    return {};
  });
}
