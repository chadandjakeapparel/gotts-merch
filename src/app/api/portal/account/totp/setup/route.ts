import QRCode from "qrcode";
import { startTotpSetup } from "@/lib/portal/auth";
import { handle } from "@/lib/portal/http";

/** Starts (or restarts) 2FA enrollment for the signed-in staff login -- a fresh secret, not yet turned on. */
export async function POST(request: Request) {
  return handle(request, { staff: true }, async ({ user }) => {
    const { secret, otpauthUri } = await startTotpSetup(user);
    const qrDataUrl = await QRCode.toDataURL(otpauthUri);
    return { secret, qrDataUrl };
  });
}
