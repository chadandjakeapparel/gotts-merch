import { redirect } from "next/navigation";
import { AccessDenied } from "@/components/portal/access-denied";
import { EmailSettingsApp } from "@/components/portal/email-settings-app";
import { PortalHeader } from "@/components/portal/portal-header";
import { getEmailSettings } from "@/lib/portal/email-settings";
import { can } from "@/lib/portal/permissions";
import { requireUser, toViewer } from "@/lib/portal/session";

export const dynamic = "force-dynamic";

export default async function EmailSettingsPage() {
  const user = await requireUser();
  if (user.role !== "staff") redirect("/portal");

  if (!(await can(user, "email-settings"))) {
    return (
      <div className="portal">
        <PortalHeader current="email-settings" viewer={await toViewer(user)} />
        <main className="portal-main">
          <AccessDenied area="Email Settings" />
        </main>
      </div>
    );
  }
  const emailSettings = await getEmailSettings();
  return (
    <div className="portal">
      <PortalHeader current="email-settings" viewer={await toViewer(user)} />
      <main className="portal-main">
        <EmailSettingsApp initial={emailSettings} />
      </main>
    </div>
  );
}
