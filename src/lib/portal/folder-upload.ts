import { deleteBlobs } from "./blob";
import { db } from "./db";
import { findOrAddPhotoColor, isDesignerPhotoType, matchFolderPhoto, setDesignerProductImage } from "./designer-products";
import { addFolderFile } from "./files";
import type { FolderFile } from "./types";

export const FOLDER_FILE_MAX_BYTES = 15 * 1024 * 1024;

type Stored = { fileName: string; url: string; contentType: string; size: number };

async function inProductDesigner(folderId: number): Promise<boolean> {
  const sql = await db();
  const [row] = await sql`
    with recursive up as (
      select id, name, parent_folder_id from file_folders where id = ${folderId}
      union all select f.id, f.name, f.parent_folder_id from file_folders f join up on f.id = up.parent_folder_id)
    select 1 from up where parent_folder_id is null and name = 'Product Designer'`;
  return Boolean(row);
}

/**
 * Records a file that has just been put in storage. A correctly named photo
 * dropped anywhere in the Product Designer cabinet becomes that product's
 * photo, filed in the product's own folder (adding the color if it's a new
 * one), exactly as if uploaded from the Designer Products page. Anything else
 * is an ordinary file.
 */
export async function recordFolderUpload(
  folderId: number,
  stored: Stored,
  uploadedBy: string,
  loadImage: () => Promise<Buffer>,
): Promise<{ file: FolderFile; note?: string }> {
  const designer = await inProductDesigner(folderId);
  const matched = designer && isDesignerPhotoType(stored.contentType) ? await matchFolderPhoto(folderId, stored.fileName) : null;

  if (matched) {
    try {
      const color = await findOrAddPhotoColor(matched.productId, matched.colorName, loadImage);
      const { file } = await setDesignerProductImage(matched.productId, matched.sideId, color.id, stored.url, stored.size, uploadedBy);
      const notes: string[] = [];
      if (color.added) notes.push(`Added the new color "${color.name}".`);
      const sql = await db();
      const [home] = await sql`select id, name from file_folders where product_id = ${matched.productId}`;
      if (home && Number(home.id) !== folderId) notes.push(`Filed in the "${String(home.name)}" folder.`);
      return { file, note: notes.join(" ") || undefined };
    } catch (error) {
      await deleteBlobs([stored.url]);
      throw error;
    }
  }

  const file = await addFolderFile(folderId, stored, uploadedBy);
  const note =
    designer && isDesignerPhotoType(stored.contentType)
      ? "Saved, but the name didn't match a product's photo naming (style_color_Model_side), so it won't show up in the designer tool."
      : undefined;
  return { file, note };
}
