import { redirect } from "next/navigation";
import { AccessDenied } from "@/components/portal/access-denied";
import { PaymentProcessingApp } from "@/components/portal/payment-processing-app";
import { PortalHeader } from "@/components/portal/portal-header";
import { getPaymentProcessorSettings } from "@/lib/portal/payment-settings";
import { requireUser, toViewer } from "@/lib/portal/session";

export const dynamic = "force-dynamic";

export default async function PaymentProcessingPage() {
  const user = await requireUser();
  if (user.role !== "staff") redirect("/portal");
  // Never delegable -- this governs where every customer's money actually goes, whatever
  // Roles & Permissions itself says.
  if ((user.staffRole ?? "admin") !== "admin") {
    return (
      <div className="portal">
        <PortalHeader current="payment-processing" viewer={await toViewer(user)} />
        <main className="portal-main">
          <AccessDenied area="Credit Card Processing" />
        </main>
      </div>
    );
  }
  const settings = await getPaymentProcessorSettings();
  return (
    <div className="portal">
      <PortalHeader current="payment-processing" viewer={await toViewer(user)} />
      <main className="portal-main">
        <PaymentProcessingApp initial={settings} />
      </main>
    </div>
  );
}
