import { createUser, listUnlinkedClients, listUserAccessByClient } from "@/lib/portal/accounts";
import { ensureCustomerClient, getCustomer } from "@/lib/portal/customers";
import { handle, int, PortalError, readJson, text } from "@/lib/portal/http";

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "customers" }, async () => {
    const customer = await getCustomer(int((await params).id));
    if (!customer) throw new PortalError("That customer no longer exists.", 404);
    if (customer.clientId == null) {
      return { clientId: null, logins: [], unlinkedClients: await listUnlinkedClients() };
    }
    return { clientId: customer.clientId, logins: await listUserAccessByClient(customer.clientId), unlinkedClients: [] };
  });
}

/** Creates a portal login for this customer, linking it to a client (creating one) if it doesn't have one yet. */
export async function POST(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "customers" }, async ({ user }) => {
    const id = int((await params).id);
    const body = await readJson(request);
    const clientId = await ensureCustomerClient(id);
    const result = await createUser(
      {
        email: text(body.email, 200),
        name: text(body.name, 120),
        role: "client",
        clientId,
      },
      user,
    );
    return { clientId, ...result };
  });
}
