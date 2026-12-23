import { redirect } from "next/navigation";
import { AccessDenied } from "@/components/portal/access-denied";
import { PortalHeader } from "@/components/portal/portal-header";
import { SavedDesignsApp } from "@/components/portal/saved-designs-app";
import { listDesignerSavedDesignThreads } from "@/lib/portal/designer-saved-designs";
import { can } from "@/lib/portal/permissions";
import { requireUser, toViewer } from "@/lib/portal/session";

export const dynamic = "force-dynamic";

export default async function SavedDesignsPage() {
  const user = await requireUser();
  if (user.role !== "staff") redirect("/portal");

  if (!(await can(user, "saved-designs"))) {
    return (
      <div className="portal">
        <PortalHeader current="saved-designs" viewer={await toViewer(user)} />
        <main className="portal-main">
          <AccessDenied area="Saved Designs" />
        </main>
      </div>
    );
  }
  const threads = await listDesignerSavedDesignThreads();
  return (
    <div className="portal">
      <PortalHeader current="saved-designs" viewer={await toViewer(user)} />
      <main className="portal-main">
        <SavedDesignsApp threads={threads} />
      </main>
    </div>
  );
}
