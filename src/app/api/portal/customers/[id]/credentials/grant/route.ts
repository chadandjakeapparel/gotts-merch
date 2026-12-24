import { grantClientAccess } from "@/lib/portal/accounts";
import { getCustomer } from "@/lib/portal/customers";
import { handle, PortalError, int, readJson, text } from "@/lib/portal/http";

type Params = { params: Promise<{ id: string }> };

/** Gives an existing client login (by email) extra access to this customer, alongside whatever its own is. */
export async function POST(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "customers" }, async () => {
    const customer = await getCustomer(int((await params).id));
    if (!customer?.clientId) throw new PortalError("This customer doesn't have a login set up yet.", 404);
    const body = await readJson(request);
    const email = text(body.email, 200);
    if (!email) throw new PortalError("Enter the login's email address.");
    return await grantClientAccess(email, customer.clientId);
  });
}
