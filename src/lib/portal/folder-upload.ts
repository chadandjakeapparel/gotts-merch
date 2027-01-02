import { deleteBlobs } from "./blob";
import { findOrAddPhotoColor, isDesignerPhotoType, matchProductPhotoName, setDesignerProductImage } from "./designer-products";
import { addFolderFile, getFolderProductId } from "./files";
import type { FolderFile } from "./types";

export const FOLDER_FILE_MAX_BYTES = 15 * 1024 * 1024;

type Stored = { fileName: string; url: string; contentType: string; size: number };

/**
 * Records a file that has just been put in storage. Dropped into a designer
 * product's folder and named for one of its sides, it becomes that product's
 * photo exactly as if uploaded from the Designer Products page (adding the
 * color if it's a new one); otherwise it is an ordinary file.
 */
export async function recordFolderUpload(
  folderId: number,
  stored: Stored,
  uploadedBy: string,
  loadImage: () => Promise<Buffer>,
): Promise<{ file: FolderFile; note?: string }> {
  const productId = await getFolderProductId(folderId);
  const matched =
    productId && isDesignerPhotoType(stored.contentType) ? await matchProductPhotoName(productId, stored.fileName) : null;

  if (matched) {
    try {
      const color = await findOrAddPhotoColor(productId, matched.colorName, loadImage);
      const { file } = await setDesignerProductImage(productId, matched.sideId, color.id, stored.url, stored.size, uploadedBy);
      return { file, note: color.added ? `Added the new color "${color.name}".` : undefined };
    } catch (error) {
      await deleteBlobs([stored.url]);
      throw error;
    }
  }

  const file = await addFolderFile(folderId, stored, uploadedBy);
  const note = productId
    ? "Saved, but the name didn't match this product's photo naming (style_color_Model_side), so it won't show up in the designer tool."
    : undefined;
  return { file, note };
}
