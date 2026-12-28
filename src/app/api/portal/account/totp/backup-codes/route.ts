import { regenerateBackupCodes } from "@/lib/portal/auth";
import { handle, PortalError, readJson, text } from "@/lib/portal/http";

/** Invalidates this login's existing backup codes and mints a fresh set. */
export async function POST(request: Request) {
  return handle(request, { staff: true }, async ({ user }) => {
    const body = await readJson(request);
    const result = await regenerateBackupCodes(user, text(body.password, 200));
    if (!result.ok) throw new PortalError(result.error);
    return { backupCodes: result.backupCodes };
  });
}
