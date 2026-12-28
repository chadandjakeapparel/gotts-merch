import { disableTotp } from "@/lib/portal/auth";
import { handle, PortalError, readJson, text } from "@/lib/portal/http";

export async function POST(request: Request) {
  return handle(request, { staff: true }, async ({ user }) => {
    const body = await readJson(request);
    const problem = await disableTotp(user, text(body.password, 200));
    if (problem) throw new PortalError(problem);
    return {};
  });
}
