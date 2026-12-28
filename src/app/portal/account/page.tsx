import { AccountForm } from "@/components/portal/account-form";
import { PortalHeader } from "@/components/portal/portal-header";
import { MIN_PASSWORD } from "@/lib/portal/auth";
import { requireUser, toViewer } from "@/lib/portal/session";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const user = await requireUser({ allowPasswordChange: true });
  return (
    <div className="portal">
      <PortalHeader current="account" viewer={await toViewer(user)} />
      <main className="portal-main narrow">
        <AccountForm email={user.email} isStaff={user.role === "staff"} minLength={MIN_PASSWORD} mustChange={user.mustChangePassword} totpEnabled={user.totpEnabled} />
      </main>
    </div>
  );
}
