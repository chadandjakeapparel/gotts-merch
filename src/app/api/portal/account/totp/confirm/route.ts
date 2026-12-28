import { confirmTotpSetup } from "@/lib/portal/auth";
import { handle, PortalError, readJson, text } from "@/lib/portal/http";

/** Confirms enrollment with one real code and turns 2FA on, returning this login's one-time backup codes. */
export async function POST(request: Request) {
  return handle(request, { staff: true }, async ({ user }) => {
    const body = await readJson(request);
    const result = await confirmTotpSetup(user, text(body.code, 20));
    if (!result.ok) throw new PortalError(result.error);
    return { backupCodes: result.backupCodes };
  });
}
