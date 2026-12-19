import { notFound, redirect } from "next/navigation";
import { CustomerDetailApp } from "@/components/portal/customer-detail-app";
import { AccessDenied } from "@/components/portal/access-denied";
import { PortalHeader } from "@/components/portal/portal-header";
import { listUsers } from "@/lib/portal/accounts";
import { getCustomer, listCustomers, listSalesReps } from "@/lib/portal/customers";
import { listJobsByCustomer } from "@/lib/portal/jobs";
import { enabledProviders, getPaymentProcessorSettings } from "@/lib/portal/payment-settings";
import { can } from "@/lib/portal/permissions";
import { requireUser, toViewer } from "@/lib/portal/session";
import { listTasks } from "@/lib/portal/tasks";
import type { JobPaymentProvider } from "@/lib/portal/types";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export default async function CustomerDetailPage({ params }: Params) {
  const user = await requireUser();
  if (user.role !== "staff") redirect("/portal");

  if (!(await can(user, "customers"))) {
    return (
      <div className="portal">
        <PortalHeader current="customers" viewer={await toViewer(user)} />
        <main className="portal-main">
          <AccessDenied area="Customers" />
        </main>
      </div>
    );
  }

  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const customer = await getCustomer(id);
  if (!customer) notFound();

  let jobs: Awaited<ReturnType<typeof listJobsByCustomer>> = [];
  let customers: Awaited<ReturnType<typeof listCustomers>> = [];
  let salesReps: Awaited<ReturnType<typeof listSalesReps>> = [];
  let tasks: Awaited<ReturnType<typeof listTasks>> = [];
  let loadError = "";
  const [jobsResult, customersResult, repsResult, usersResult, tasksResult, paymentSettingsResult] = await Promise.allSettled([
    listJobsByCustomer(id),
    listCustomers(),
    listSalesReps(),
    listUsers(),
    listTasks(),
    getPaymentProcessorSettings(),
  ]);
  if (jobsResult.status === "fulfilled") {
    jobs = jobsResult.value;
  } else {
    console.error("[portal]", jobsResult.reason);
    loadError = "This customer's jobs couldn't be loaded. Refresh the page to try again.";
  }
  if (customersResult.status === "fulfilled") customers = customersResult.value;
  else console.error("[portal]", customersResult.reason);
  if (repsResult.status === "fulfilled") salesReps = repsResult.value;
  else console.error("[portal]", repsResult.reason);
  const staffUsers =
    usersResult.status === "fulfilled"
      ? usersResult.value.filter((u) => u.role === "staff").map((u) => ({ id: u.id, name: u.name, email: u.email }))
      : [];
  if (tasksResult.status === "fulfilled") tasks = tasksResult.value;
  else console.error("[portal]", tasksResult.reason);
  const providers: JobPaymentProvider[] =
    paymentSettingsResult.status === "fulfilled" ? enabledProviders(paymentSettingsResult.value) : ["paypal"];
  if (paymentSettingsResult.status === "rejected") console.error("[portal]", paymentSettingsResult.reason);

  return (
    <div className="portal">
      <PortalHeader current="customers" viewer={await toViewer(user)} />
      <main className="portal-main">
        <CustomerDetailApp
          currentUserName={user.name || user.email}
          customer={customer}
          enabledProviders={providers}
          initialCustomers={customers}
          initialJobs={jobs}
          initialTasks={tasks}
          loadError={loadError}
          salesReps={salesReps}
          staffUsers={staffUsers}
        />
      </main>
    </div>
  );
}
