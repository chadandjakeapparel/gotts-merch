/**
 * Content-types safe to label a stored file with. Never trust the uploading
 * browser's own `file.type` for this -- it's client-controlled, so a
 * mislabeled upload (e.g. claiming `text/html`) could otherwise get served
 * back and rendered live as a page instead of downloaded as a file.
 */
const SAFE_CONTENT_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  csv: "text/csv",
  txt: "text/plain",
  zip: "application/zip",
};

/** Maps a file's own extension to the content-type it's stored and served with. Anything not recognized here (including active-content types like HTML or JS) is served as a generic download instead of guessing. */
export function safeContentType(extension: string): string {
  return SAFE_CONTENT_TYPES[extension.toLowerCase()] || "application/octet-stream";
}
