import { redirect } from "next/navigation";
import { FilesApp } from "@/components/portal/files-app";
import { AccessDenied } from "@/components/portal/access-denied";
import { PortalHeader } from "@/components/portal/portal-header";
import { listFolders } from "@/lib/portal/files";
import { can } from "@/lib/portal/permissions";
import { requireUser, toViewer } from "@/lib/portal/session";

export const dynamic = "force-dynamic";

export default async function FilesPage() {
  const user = await requireUser();
  if (user.role !== "staff") redirect("/portal");

  if (!(await can(user, "files"))) {
    return (
      <div className="portal">
        <PortalHeader current="files" viewer={await toViewer(user)} />
        <main className="portal-main">
          <AccessDenied area="Files" />
        </main>
      </div>
    );
  }

  let folders: Awaited<ReturnType<typeof listFolders>> = [];
  let loadError = "";
  try {
    folders = await listFolders(null);
  } catch (error) {
    console.error("[portal]", error);
    loadError = "The folder list couldn't be loaded. Refresh the page to try again.";
  }

  // "Internal" (the everyday files staff use day to day) is the default
  // landing view, not a flat list of the two master folders -- the header's
  // cabinet switcher (see FolderDetailApp) is how staff reach "Product
  // Designer" from there. Falls through to the flat list below only if
  // "Internal" couldn't be found (load error, or a database that hasn't
  // bootstrapped it yet).
  const internal = folders.find((f) => f.name === "Internal");
  if (internal && !loadError) redirect(`/portal/files/${internal.id}`);

  return (
    <div className="portal">
      <PortalHeader current="files" viewer={await toViewer(user)} />
      <main className="portal-main">
        <FilesApp initialFolders={folders} cabinets={folders} loadError={loadError} />
      </main>
    </div>
  );
}
