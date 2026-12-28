import { deleteClient, renameClient, rotateWebhookKey } from "@/lib/portal/accounts";
import { handle, int, readJson, text } from "@/lib/portal/http";

type Params = { params: Promise<{ id: string }> };

/** `{ name }` renames the client; `{ action: "rotate" }` issues a new JotForm link. */
export async function PATCH(request: Request, { params }: Params) {
  return handle(request, { adminOnly: true }, async () => {
    const id = int((await params).id);
    const body = await readJson(request);
    if (body.action === "rotate") await rotateWebhookKey(id);
    else await renameClient(id, text(body.name, 120));
    return {};
  });
}

/** Only succeeds when the client has no style lines, orders or logins left -- otherwise explains what to remove first. */
export async function DELETE(request: Request, { params }: Params) {
  return handle(request, { adminOnly: true }, async ({ user }) => {
    await deleteClient(int((await params).id), user);
    return {};
  });
}
