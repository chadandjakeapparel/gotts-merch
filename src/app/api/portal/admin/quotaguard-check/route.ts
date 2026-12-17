import { handle, PortalError } from "@/lib/portal/http";
import { proxyFetch } from "@/lib/portal/quotaguard";

/** Confirms outbound requests actually route through the QuotaGuard static-IP proxy, by hitting a public IP-echo service and reporting back what address it saw -- should match one of the two static IPs QuotaGuard assigned. */
export async function GET(request: Request) {
  return handle(request, { adminOnly: true }, async () => {
    const res = await proxyFetch("https://checkip.amazonaws.com/");
    if (!res.ok) throw new PortalError(`The proxy check failed (status ${res.status}).`, 502);
    const ip = (await res.text()).trim();
    return { ip };
  });
}
