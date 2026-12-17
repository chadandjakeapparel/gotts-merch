import { PortalError } from "./http";
import { proxyFetch } from "./quotaguard";

const BASE_URL = "https://api.mercury.com/api/v1";

/** Calls Mercury's API through the QuotaGuard static-IP proxy, using the bearer token Mercury's IP allowlist is bound to. */
export async function mercuryFetch(path: string, init: NonNullable<Parameters<typeof proxyFetch>[1]> = {}) {
  const token = process.env.MERCURY_API_TOKEN;
  if (!token) throw new PortalError("MERCURY_API_TOKEN isn't configured.", 500);
  const res = await proxyFetch(`${BASE_URL}${path}`, {
    ...init,
    headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new PortalError(`Mercury API error ${res.status}: ${body.slice(0, 300)}`, 502);
  }
  return res.json();
}
