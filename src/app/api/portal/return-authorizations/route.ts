import { toReturnAuthorizationInput } from "@/lib/portal/inputs";
import { handle, readJson } from "@/lib/portal/http";
import { createReturnAuthorization, listReturnAuthorizations } from "@/lib/portal/return-authorizations";

export async function GET(request: Request) {
  return handle(request, { staff: true, area: "purchase-orders" }, async () => {
    const returnAuthorizations = await listReturnAuthorizations();
    return { returnAuthorizations };
  });
}

export async function POST(request: Request) {
  return handle(request, { staff: true, area: "purchase-orders" }, async ({ user }) => {
    const body = await readJson(request);
    const id = await createReturnAuthorization(toReturnAuthorizationInput(body), user.name || user.email);
    return { id };
  });
}
