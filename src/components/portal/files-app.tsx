"use client";

import Link from "next/link";
import { upload } from "@vercel/blob/client";
import { Fragment, useEffect, useMemo, useState } from "react";
import { safeContentType } from "@/lib/portal/upload";
import type { FileFolder, FolderFeedback, FolderFile, FolderPathEntry } from "@/lib/portal/types";
import { api } from "./api";
import { CopyField } from "./admin-app";
import { ImageLightbox, isImageFile } from "./image-lightbox";
import { TimeStamp } from "./time-stamp";

const count = new Intl.NumberFormat("en-US");

function fmtFileSize(bytes: number) {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Images open/preview directly; anything else forces a download instead of letting the browser render it live (a stored content-type isn't fully trustworthy). */
function fileHref(f: Pick<FolderFile, "url" | "contentType">) {
  if (isImageFile(f.contentType)) return f.url;
  return `${f.url}${f.url.includes("?") ? "&" : "?"}download=1`;
}

function useSubmit(onDone: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (run: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await run();
      await onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work. Try again.");
      setBusy(false);
    }
  };
  return { busy, error, setError, submit };
}

function ModalFrame({
  title,
  children,
  footer,
  close,
}: {
  title: string;
  children: React.ReactNode;
  footer: React.ReactNode;
  close: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);
  return (
    <div className="portal-scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div aria-modal="true" className="portal-modal" role="dialog">
        <div className="portal-modal-head"><h2>{title}</h2></div>
        <div className="portal-modal-body">{children}</div>
        <div className="portal-modal-foot">{footer}</div>
      </div>
    </div>
  );
}

/** Quick-jump between the file cabinets (the two root folders, "Internal" and "Product Designer") without drilling back through the root folder list. */
function CabinetTabs({ cabinets, activeId }: { cabinets: FileFolder[]; activeId?: number }) {
  if (cabinets.length < 2) return null;
  return (
    <nav aria-label="File cabinets" className="portal-tabs" role="tablist">
      {cabinets.map((c) => (
        <Link aria-selected={c.id === activeId} href={`/portal/files/${c.id}`} key={c.id} role="tab">
          {c.name}
        </Link>
      ))}
    </nav>
  );
}

function FolderTable({ folders }: { folders: FileFolder[] }) {
  return (
    <div className="portal-table-wrap">
      <table className="portal-table">
        <thead>
          <tr>
            <th>Folder</th>
            <th className="r">Subfolders</th>
            <th className="r">Files</th>
            <th>Shared externally</th>
            <th>Created</th>
          </tr>
        </thead>
        <tbody>
          {folders.length ? (
            folders.map((f) => (
              <tr key={f.id}>
                <td><Link className="portal-link" href={`/portal/files/${f.id}`}>{f.name}</Link></td>
                <td className="r">{count.format(f.subfolderCount)}</td>
                <td className="r">{count.format(f.files.length)}</td>
                <td>{f.shareExternally ? <span className="portal-pill ok">Shared</span> : null}</td>
                <td><TimeStamp value={f.createdAt} /></td>
              </tr>
            ))
          ) : (
            <tr><td className="portal-col-empty" colSpan={5}>No folders yet.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function FilesApp({
  initialFolders,
  cabinets,
  loadError,
}: {
  initialFolders: FileFolder[];
  cabinets: FileFolder[];
  loadError: string;
}) {
  const [folders, setFolders] = useState(initialFolders);
  const [error, setError] = useState(loadError);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);

  const reload = async () => {
    try {
      const res = await api<{ folders: FileFolder[] }>("GET", "/api/portal/files");
      setFolders(res.folders);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "The folder list couldn't be refreshed.");
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return folders;
    return folders.filter((f) => f.name.toLowerCase().includes(q));
  }, [folders, query]);

  return (
    <div className="portal-crm">
      <div className="portal-title-row">
        <div>
          <span className="portal-eyebrow">Internal</span>
          <h1>Files</h1>
        </div>
        <button className="portal-btn primary" onClick={() => setAdding(true)} type="button">New folder</button>
      </div>
      <CabinetTabs cabinets={cabinets} />
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}

      <div className="portal-toolbar">
        <input
          aria-label="Search folders"
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search folders…"
          type="search"
          value={query}
        />
      </div>

      <FolderTable folders={filtered} />

      {adding ? <NewFolderModal close={() => setAdding(false)} onSaved={reload} parentFolderId={null} /> : null}
    </div>
  );
}

function NewFolderModal({
  close,
  onSaved,
  parentFolderId,
}: {
  close: () => void;
  onSaved: () => Promise<void>;
  parentFolderId: number | null;
}) {
  const [name, setName] = useState("");
  const { busy, error, setError, submit } = useSubmit(async () => {
    await onSaved();
    close();
  });

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError("Give the folder a name.");
    void submit(() => api("POST", "/api/portal/files", { name, parentFolderId }));
  }

  return (
    <ModalFrame
      close={close}
      footer={
        <>
          <button className="portal-btn" onClick={close} type="button">Cancel</button>
          <button className="portal-btn primary" disabled={busy} onClick={save} type="button">Create folder</button>
        </>
      }
      title={parentFolderId == null ? "New folder" : "New subfolder"}
    >
      <label className="portal-field">Folder name<input autoFocus onChange={(e) => setName(e.target.value)} value={name} /></label>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}
    </ModalFrame>
  );
}

export function FolderDetailApp({
  folder: initialFolder,
  subfolders: initialSubfolders,
  path,
  cabinets,
}: {
  folder: FileFolder;
  subfolders: FileFolder[];
  path: FolderPathEntry[];
  cabinets: FileFolder[];
}) {
  const [folder, setFolder] = useState(initialFolder);
  const [subfolders, setSubfolders] = useState(initialSubfolders);
  const [error, setError] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(folder.name);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [addingSubfolder, setAddingSubfolder] = useState(false);

  const reload = async () => {
    try {
      const res = await api<{ folder: FileFolder; subfolders: FileFolder[] }>("GET", `/api/portal/files/${folder.id}`);
      setFolder(res.folder);
      setSubfolders(res.subfolders);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "This folder couldn't be refreshed.");
    }
  };

  async function saveName() {
    if (!nameDraft.trim()) return;
    try {
      await api("PATCH", `/api/portal/files/${folder.id}`, { name: nameDraft });
      setRenaming(false);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't rename this folder.");
    }
  }

  async function handleDelete() {
    setDeleting(true);
    try {
      await api("DELETE", `/api/portal/files/${folder.id}`);
      window.location.assign("/portal/files");
    } catch (err) {
      setDeleting(false);
      setError(err instanceof Error ? err.message : "Couldn't delete this folder.");
    }
  }

  return (
    <div className="portal-crm">
      <CabinetTabs activeId={path[0]?.id} cabinets={cabinets} />
      <nav aria-label="Folder path" className="portal-breadcrumb">
        <Link className="portal-link" href="/portal/files">All folders</Link>
        {path.slice(0, -1).map((p) => (
          <Fragment key={p.id}>
            {" / "}
            <Link className="portal-link" href={`/portal/files/${p.id}`}>{p.name}</Link>
          </Fragment>
        ))}
        {" / "}
        {folder.name}
      </nav>

      <div className="portal-title-row">
        <div>
          <span className="portal-eyebrow">Folder</span>
          {renaming ? (
            <span className="portal-inline">
              <input autoFocus onChange={(e) => setNameDraft(e.target.value)} value={nameDraft} />
              <button className="portal-btn small primary" onClick={() => void saveName()} type="button">Save</button>
              <button className="portal-btn small" onClick={() => { setRenaming(false); setNameDraft(folder.name); }} type="button">Cancel</button>
            </span>
          ) : (
            <h1>{folder.name}</h1>
          )}
        </div>
        {!renaming ? (
          <span className="portal-row-actions">
            {confirmingDelete ? (
              <>
                <span className="portal-muted small">Delete this folder, its subfolders, and all their files?</span>
                <button className="portal-btn small danger" disabled={deleting} onClick={() => void handleDelete()} type="button">Delete</button>
                <button className="portal-btn small" onClick={() => setConfirmingDelete(false)} type="button">Cancel</button>
              </>
            ) : (
              <>
                <button className="portal-btn danger" onClick={() => setConfirmingDelete(true)} type="button">Delete</button>
                <button className="portal-btn primary" onClick={() => setRenaming(true)} type="button">Rename</button>
              </>
            )}
          </span>
        ) : null}
      </div>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}

      <SharingSettings folder={folder} onChanged={reload} />

      {folder.name === "Product Designer" && folder.parentFolderId == null ? (
        <OrganizePhotosButton onChanged={reload} />
      ) : null}

      <section className="portal-panel">
        <div className="portal-panel-head">
          <h2>Subfolders</h2>
          <button className="portal-btn" onClick={() => setAddingSubfolder(true)} type="button">New subfolder</button>
        </div>
        <FolderTable folders={subfolders} />
      </section>

      <FolderFilesSection folder={folder} onChanged={reload} />

      {folder.shareExternally ? <FeedbackSection feedback={folder.feedback} /> : null}

      {addingSubfolder ? (
        <NewFolderModal close={() => setAddingSubfolder(false)} onSaved={reload} parentFolderId={folder.id} />
      ) : null}
    </div>
  );
}

function OrganizePhotosButton({ onChanged }: { onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");

  async function run() {
    setBusy(true);
    setError("");
    setResult("");
    try {
      const res = await api<{ moved: number; skipped: number; addedColors: string[] }>("POST", "/api/portal/admin/designer-products/organize");
      if (res.moved) {
        setResult(
          `Moved ${res.moved} photo${res.moved === 1 ? "" : "s"} into their product folders.` +
            (res.addedColors.length ? ` Added new colors: ${res.addedColors.join(", ")}.` : "") +
            (res.skipped ? ` ${res.skipped} name${res.skipped === 1 ? "" : "s"} didn't match a product and ${res.skipped === 1 ? "was" : "were"} left here.` : ""),
        );
      } else if (res.skipped) {
        setResult(`${res.skipped} loose photo${res.skipped === 1 ? "" : "s"} didn't match a product's naming and were left here.`);
      } else {
        setResult("Nothing to organize -- every photo here is already in its product's folder.");
      }
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't organize these photos.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="portal-panel">
      <div className="portal-panel-head">
        <h2>Organize photos</h2>
        <button className="portal-btn" disabled={busy} onClick={() => void run()} type="button">
          {busy ? "Organizing…" : "Organize into product folders"}
        </button>
      </div>
      <p className="portal-muted small">
        Sorts any correctly-named photo sitting loose here (not yet in a product&apos;s own folder) into that product&apos;s folder.
      </p>
      {error ? <p className="portal-msg err" role="alert">{error}</p> : null}
      {result ? <p className="portal-msg" role="status">{result}</p> : null}
    </section>
  );
}

function SharingSettings({ folder, onChanged }: { folder: FileFolder; onChanged: () => Promise<void> }) {
  const [shareExternally, setShareExternally] = useState(folder.shareExternally);
  const [shareToken, setShareToken] = useState(folder.shareToken);
  const [shareTitle, setShareTitle] = useState(folder.shareTitle);
  const [password, setPassword] = useState("");
  const [origin, setOrigin] = useState("");
  const { busy, error, setError, submit } = useSubmit(onChanged);

  useEffect(() => {
    setShareExternally(folder.shareExternally);
    setShareToken(folder.shareToken);
    setShareTitle(folder.shareTitle);
  }, [folder.shareExternally, folder.shareToken, folder.shareTitle]);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const shareUrl = `${origin}/files/${shareToken}`;

  function save() {
    if (shareExternally && !folder.hasSharePassword && !password.trim()) {
      return setError("Set a password before sharing this folder externally.");
    }
    if (!shareToken.trim()) return setError("Give this folder's link a few letters or numbers.");
    void submit(async () => {
      await api("PATCH", `/api/portal/files/${folder.id}/sharing`, { shareExternally, password, shareToken, shareTitle });
      setPassword("");
    });
  }

  return (
    <section className="portal-panel">
      <div className="portal-panel-head"><h2>Sharing</h2></div>
      <div className="portal-panel-body">
        <label className="portal-check">
          <input checked={shareExternally} onChange={(e) => setShareExternally(e.target.checked)} type="checkbox" />
          Share this folder externally
        </label>
        {shareExternally ? (
          <>
            <label className="portal-field">
              Custom link
              <div className="portal-inline">
                <span className="portal-muted mono">{origin}/files/</span>
                <input onChange={(e) => setShareToken(e.target.value)} value={shareToken} />
              </div>
            </label>
            <label className="portal-field">
              Page title
              <input onChange={(e) => setShareTitle(e.target.value)} placeholder={folder.name} value={shareTitle} />
            </label>
            {folder.sharePassword ? <CopyField label="Current password" value={folder.sharePassword} /> : null}
            <label className="portal-field">
              {folder.hasSharePassword ? "New password (leave blank to keep the current one)" : "Password"}
              <input autoComplete="off" onChange={(e) => setPassword(e.target.value)} type="text" value={password} />
            </label>
            <CopyField label="Share link" value={shareUrl} />
            <p className="portal-hint">Anyone with this link and the password can view and download these files.</p>
          </>
        ) : null}
        {error ? <p className="portal-msg err" role="alert">{error}</p> : null}
        <span className="portal-row-actions">
          <button className="portal-btn primary" disabled={busy} onClick={save} type="button">Save sharing settings</button>
        </span>
      </div>
    </section>
  );
}

/** Hosting caps a request at about 4.5 MB, so anything near that goes straight to storage instead. */
const DIRECT_UPLOAD_OVER = 4 * 1024 * 1024;

/** Uploads one file into a folder and returns the server's note about it, if any. */
async function uploadFolderFile(folderId: number, file: File): Promise<string | undefined> {
  const route = `/api/portal/files/${folderId}/files`;
  let response: Response;
  if (file.size > DIRECT_UPLOAD_OVER) {
    if (file.size > 15 * 1024 * 1024) throw new Error("File is too large (max 15MB)");
    const extension = /\.([a-zA-Z0-9]+)$/.exec(file.name)?.[1]?.toLowerCase() ?? "";
    const blob = await upload(`folder-files/${folderId}/${Date.now()}${extension ? `.${extension}` : ""}`, file, {
      access: "public",
      handleUploadUrl: `${route}/direct`,
      contentType: safeContentType(extension),
    });
    response = await fetch(`${route}/direct`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "file", url: blob.url, name: file.name }),
    });
  } else {
    const formData = new FormData();
    formData.append("file", file);
    response = await fetch(route, { method: "POST", body: formData });
  }
  const data = (await response.json()) as { ok?: boolean; error?: string; note?: string };
  if (!response.ok || !data.ok) throw new Error(data.error || "Upload failed");
  return data.note;
}

function FolderFilesSection({ folder, onChanged }: { folder: FileFolder; onChanged: () => Promise<void> }) {
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [removingId, setRemovingId] = useState<number | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState("");

  const imageFiles = useMemo(() => folder.files.filter((f) => isImageFile(f.contentType)), [folder.files]);

  async function uploadFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList);
    if (!files.length) return;
    setUploading(true);
    setError("");
    setNote("");
    try {
      const notes: string[] = [];
      const failures: string[] = [];
      // One failure doesn't stop the rest of a batch.
      for (const file of files) {
        try {
          const note = await uploadFolderFile(folder.id, file);
          if (note) notes.push(`${file.name}: ${note}`);
        } catch (err) {
          failures.push(`${file.name}: ${err instanceof Error ? err.message : "Upload failed"}`);
        }
      }
      if (notes.length) setNote(notes.join(" "));
      if (failures.length) setError(failures.join(" "));
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function removeFile(file: FolderFile) {
    setRemovingId(file.id);
    setError("");
    try {
      await api("DELETE", `/api/portal/files/${folder.id}/files/${file.id}`);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't remove that file.");
    } finally {
      setRemovingId(null);
    }
  }

  async function renameFile(file: FolderFile) {
    if (!renameDraft.trim()) return;
    setError("");
    try {
      await api("PATCH", `/api/portal/files/${folder.id}/files/${file.id}`, { fileName: renameDraft });
      setRenamingId(null);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't rename that file.");
    }
  }

  return (
    <section className="portal-panel">
      <div className="portal-panel-head"><h2>Files</h2></div>
      <div className="portal-panel-body">
        <label
          className={`portal-dropzone${dragOver ? " drag-over" : ""}`}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (e.dataTransfer.files?.length) void uploadFiles(e.dataTransfer.files);
          }}
        >
          <input
            multiple
            onChange={(e) => {
              if (e.target.files?.length) void uploadFiles(e.target.files);
              e.target.value = "";
            }}
            type="file"
          />
          <span>{uploading ? "Uploading…" : "Drag files here, or click to browse"}</span>
        </label>
        {error ? <p className="portal-msg err" role="alert">{error}</p> : null}
        {note ? <p className="portal-msg warn" role="status">{note}</p> : null}
        {folder.files.length ? (
          <div className="portal-table-wrap">
            <table className="portal-table portal-file-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Uploaded by</th>
                  <th>Uploaded</th>
                  <th className="r">Size</th>
                  <th><span className="portal-sr">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {folder.files.map((f) => (
                  <tr key={f.id}>
                    {renamingId === f.id ? (
                      <td colSpan={5}>
                        <span className="portal-inline">
                          <input
                            autoFocus
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") void renameFile(f);
                              if (e.key === "Escape") setRenamingId(null);
                            }}
                            value={renameDraft}
                          />
                          <button className="portal-btn small primary" onClick={() => void renameFile(f)} type="button">Save</button>
                          <button className="portal-btn small" onClick={() => setRenamingId(null)} type="button">Cancel</button>
                        </span>
                      </td>
                    ) : (
                      <>
                        <td>
                          {isImageFile(f.contentType) ? (
                            <button
                              className="portal-file-name"
                              onClick={() => setLightboxIndex(imageFiles.findIndex((img) => img.id === f.id))}
                              type="button"
                            >
                              {f.fileName}
                            </button>
                          ) : (
                            <a href={fileHref(f)} rel="noreferrer" target="_blank">{f.fileName}</a>
                          )}
                        </td>
                        <td className="portal-muted">{f.uploadedBy || "—"}</td>
                        <td className="portal-muted"><TimeStamp value={f.createdAt} /></td>
                        <td className="r portal-muted">{fmtFileSize(f.size)}</td>
                        <td className="r">
                          <span className="portal-row-actions">
                            <button
                              className="portal-btn small"
                              aria-label={`Rename ${f.fileName}`}
                              onClick={() => { setRenamingId(f.id); setRenameDraft(f.fileName); }}
                              type="button"
                            >
                              Rename
                            </button>
                            <button
                              className="portal-btn small danger"
                              aria-label={`Remove ${f.fileName}`}
                              disabled={removingId === f.id}
                              onClick={() => void removeFile(f)}
                              type="button"
                            >
                              Remove
                            </button>
                          </span>
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="portal-muted small">No files yet.</p>
        )}
        {lightboxIndex !== null ? (
          <ImageLightbox files={imageFiles} index={lightboxIndex} onClose={() => setLightboxIndex(null)} onNavigate={setLightboxIndex} />
        ) : null}
      </div>
    </section>
  );
}

/** Feedback left by whoever's viewing this folder's public share link. */
function FeedbackSection({ feedback }: { feedback: FolderFeedback[] }) {
  return (
    <section className="portal-panel">
      <div className="portal-panel-head"><h2>Feedback</h2></div>
      <div className="portal-panel-body">
        {feedback.length ? (
          <div className="portal-activity-list">
            {feedback.map((f) => (
              <div className="portal-activity" key={f.id}>
                <div className="portal-activity-head">
                  <span>{f.name || "Someone"}{f.email ? ` · ${f.email}` : ""}</span>
                  <span><TimeStamp value={f.createdAt} /></span>
                </div>
                <p>{f.message}</p>
              </div>
            ))}
          </div>
        ) : (
          <p className="portal-muted small">No feedback left on this folder&apos;s share page yet.</p>
        )}
      </div>
    </section>
  );
}
