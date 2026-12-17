import { fetch as undiciFetch, ProxyAgent } from "undici";

let agent: ProxyAgent | null = null;

function proxyAgent(): ProxyAgent {
  if (!agent) {
    const url = process.env.QUOTAGUARD_URL;
    if (!url) throw new Error("QUOTAGUARD_URL isn't configured.");
    agent = new ProxyAgent(url);
  }
  return agent;
}

/**
 * fetch(), routed through the QuotaGuard static-IP proxy instead of Vercel's
 * own (unpredictable) outbound address. Use this for any call to an API --
 * Mercury's included -- that allowlists requests by IP.
 */
export function proxyFetch(url: string, init: NonNullable<Parameters<typeof undiciFetch>[1]> = {}) {
  return undiciFetch(url, { ...init, dispatcher: proxyAgent() });
}
