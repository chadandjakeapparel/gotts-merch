import { getState } from "@/lib/portal/data";
import { handle } from "@/lib/portal/http";

export async function GET(request: Request) {
  return handle(request, { client: true }, async ({ clientId, user }) => ({
    state: await getState(clientId, user.role === "staff"),
  }));
}
