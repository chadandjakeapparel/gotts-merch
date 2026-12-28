import { listClients } from "@/lib/portal/accounts";
import { handle } from "@/lib/portal/http";

export async function GET(request: Request) {
  return handle(request, { adminOnly: true }, async () => ({ clients: await listClients() }));
}
