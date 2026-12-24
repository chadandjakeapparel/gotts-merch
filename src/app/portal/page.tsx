import { redirect } from "next/navigation";
import Link from "next/link";
import { AccessDenied } from "@/components/portal/access-denied";
import { PortalApp } from "@/components/portal/portal-app";
import { PortalHeader } from "@/components/portal/portal-header";
import { clientName, listClients, listClientsByIds } from "@/lib/portal/accounts";
import { inventoryHeldForClient, listHeldCustomers } from "@/lib/portal/customers";
import { getState } from "@/lib/portal/data";
import { can } from "@/lib/portal/permissions";
import { requireUser, toViewer } from "@/lib/portal/session";
import type { ClientSummary, PortalState } from "@/lib/portal/types";

export const dynamic = "force-dynamic";

export default async function PortalPage({
  searchParams,
}: {
  searchParams: Promise<{ client?: string; view?: string }>;
}) {
  const user = await requireUser();
  const { client: requestedClientParam, view } = await searchParams;
  // Staff land on CRM when they open the portal fresh. This page is still reachable
  // for inventory via the nav's own Inventory link (?view=inventory) or the "Open
  // inventory" links elsewhere that pass ?client=.
  if (user.role === "staff" && !requestedClientParam && view !== "inventory") redirect("/portal/crm");
  if (user.role === "staff" && !(await can(user, "inventory"))) {
    return (
      <div className="portal">
        <PortalHeader current="inventory" viewer={await toViewer(user)} />
        <main className="portal-main">
          <AccessDenied area="Inventory" />
        </main>
      </div>
    );
  }
  const viewer = await toViewer(user);

  let clients: ClientSummary[] | null = null;
  let heldCustomers: { id: number; name: string }[] = [];
  let clientId = user.clientId ?? 0;
  let name = "";
  if (user.role === "staff") {
    clients = await listClients();
    try {
      heldCustomers = await listHeldCustomers();
    } catch (error) {
      console.error("[portal]", error);
    }
    const requested = Number(requestedClientParam);
    clientId = clients.find((c) => c.id === requested)?.id ?? clients[0]?.id ?? 0;
    name = clients.find((c) => c.id === clientId)?.name ?? "";
    if (!clientId) {
      return (
        <div className="portal">
          <PortalHeader current="inventory" viewer={viewer} />
          <main className="portal-main">
            <section className="portal-panel portal-empty">
              <h1>Add your first client</h1>
              <p className="portal-muted">Each client gets their own inventory, orders, JotForm link and logins.</p>
              <Link className="portal-btn primary" href="/portal/admin">Go to Clients &amp; logins</Link>
            </section>
          </main>
        </div>
      );
    }
  } else if (user.clientIds.length > 1) {
    // A client login with access to more than one customer (e.g. the same
    // person's business and personal accounts) gets the same switcher staff use.
    clients = await listClientsByIds(user.clientIds);
    const requested = Number(requestedClientParam);
    clientId = user.clientIds.includes(requested) ? requested : clientId;
    name = clients.find((c) => c.id === clientId)?.name ?? "";
  } else {
    name = await clientName(clientId);
  }

  let state: PortalState = { items: [], orders: [], moves: [], lowStockThreshold: 6 };
  let loadError = "";
  try {
    state = await getState(clientId, user.role === "staff");
  } catch (error) {
    console.error("[portal]", error);
    loadError = "The inventory couldn't be loaded. Refresh the page to try again.";
  }
  const inventoryHeld = await inventoryHeldForClient(clientId);

  return (
    <PortalApp
      clientId={clientId}
      clientName={name}
      clients={clients}
      heldCustomers={heldCustomers}
      initialState={state}
      inventoryHeld={inventoryHeld}
      key={clientId}
      loadError={loadError}
      viewer={viewer}
    />
  );
}
