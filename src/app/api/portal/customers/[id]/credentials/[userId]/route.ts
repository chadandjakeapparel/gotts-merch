import { clientAccessKind, deleteUser, renameUser, requireUserInClient, resetUserPassword, revokeClientAccess } from "@/lib/portal/accounts";
import { getCustomer } from "@/lib/portal/customers";
import { handle, int, PortalError, readJson, text } from "@/lib/portal/http";

type Params = { params: Promise<{ id: string; userId: string }> };

async function requireScopedUser(customerId: number, userId: number) {
  const customer = await getCustomer(customerId);
  if (!customer?.clientId) throw new PortalError("That customer doesn't have any logins yet.", 404);
  await requireUserInClient(userId, customer.clientId);
}

async function requireCustomerClientId(customerId: number) {
  const customer = await getCustomer(customerId);
  if (!customer?.clientId) throw new PortalError("That customer doesn't have any logins yet.", 404);
  return customer.clientId;
}

/**
 * `{ action: "reset" }` sets a new temporary password and returns it.
 * `{ action: "rename", name }` changes the login's display name.
 */
export async function PATCH(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "customers" }, async ({ user }) => {
    const { id, userId } = await params;
    await requireScopedUser(int(id), int(userId));
    const body = await readJson(request);
    if (body.action === "reset") return await resetUserPassword(int(userId), user);
    if (body.action === "rename") {
      await renameUser(int(userId), text(body.name, 120));
      return {};
    }
    throw new PortalError("Unknown action.");
  });
}

/** For a granted-access login, revokes just that grant; for its primary login, removes it entirely. */
export async function DELETE(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "customers" }, async ({ user }) => {
    const { id, userId } = await params;
    const clientId = await requireCustomerClientId(int(id));
    const kind = await clientAccessKind(int(userId), clientId);
    if (kind === "granted") {
      await revokeClientAccess(int(userId), clientId);
    } else if (kind === "primary") {
      await deleteUser(int(userId), user.id, user);
    } else {
      throw new PortalError("That login doesn't belong to this customer.", 404);
    }
    return {};
  });
}
