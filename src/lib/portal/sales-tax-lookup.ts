import type { JurisdictionLookup, LookupResult, ShipTo } from "./sales-tax-engine";

const API_BASE = "https://api.opentaxrate.com/v1/rate";
const LOOKUP_VERSION = "2026-12-24";

type OtrPart = { kind: string; name: string; code?: string; rate?: number };
type OtrResponse = {
  rate?: number;
  parts?: OtrPart[];
  match?: string;
  alternatives?: { name?: string; jurisdiction?: string }[];
  error?: string;
  code?: string;
};

// Publication 718: these five counties (NYC's boroughs) are reported as one jurisdiction, "New
// York City" (8081) -- see address-lookup/ADDRESS-TO-JURISDICTION.md section 4 step 3. Every
// other NY "city" part OpenTaxRate returns needs " (city)" appended to match this package's rate
// file naming (confirmed against a live White Plains lookup: OpenTaxRate returns "White Plains",
// the rate file has "White Plains (city)").
const NYC_BOROUGHS = new Set(["Bronx", "Kings", "New York", "Queens", "Richmond"]);

function nyJurisdiction(parts: OtrPart[]): string | null {
  const city = parts.find((p) => p.kind === "city");
  if (city) return city.name === "New York City" ? "New York City" : `${city.name} (city)`;
  const county = parts.find((p) => p.kind === "county");
  if (!county) return null;
  return NYC_BOROUGHS.has(county.name) ? "New York City" : county.name;
}

function flJurisdiction(parts: OtrPart[]): string | null {
  return parts.find((p) => p.kind === "county")?.name ?? null;
}

/**
 * OpenTaxRate's hosted API (api.opentaxrate.com/v1/rate), the engine Jake asked to use, behind
 * the brief's swappable JurisdictionLookup interface. Verified against the brief's own 106 FL +
 * 76 NY acceptance-test addresses before being wired in anywhere -- see the Phase 2 write-up for
 * the scored results.
 *
 * Two safety rules this wrapper adds on top of the raw API, because its own behavior doesn't
 * match the brief's "never fall back to a ZIP-based rate, a decline is safe" requirement:
 * 1. Only `match: "map"` (geocoded to an actual street/point) counts as a confident answer.
 * OpenTaxRate's own `match: "zip_area"` fallback -- used when it can't place the address on the
 * map at all -- gets treated as not_found here instead of a confident rate, since a ZIP can span
 * more than one FL county or NY jurisdiction and a wrong answer that looks valid is the one
 * failure mode the brief calls out as unacceptable.
 * 2. The jurisdiction name is translated to this package's own naming (see nyJurisdiction above)
 * so the rate always comes from this app's own rate tables, never from OpenTaxRate's own rate.
 */
export function createOpenTaxRateLookup(apiKey?: string): JurisdictionLookup {
  return {
    name: "opentaxrate-hosted-v1",
    async lookup(shipTo: ShipTo): Promise<LookupResult> {
      const params = new URLSearchParams({ street: shipTo.street, city: shipTo.city, state: shipTo.state, zip: shipTo.zip });
      const headers: Record<string, string> = {};
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

      let res: Response;
      try {
        res = await fetch(`${API_BASE}?${params.toString()}`, { headers, signal: AbortSignal.timeout(8000) });
      } catch (err) {
        return { status: "error", message: err instanceof Error ? err.message : "OpenTaxRate request failed." };
      }

      let data: OtrResponse;
      try {
        data = (await res.json()) as OtrResponse;
      } catch {
        return { status: "error", message: `OpenTaxRate returned an unreadable response (HTTP ${res.status}).` };
      }

      if (!res.ok || data.error) {
        if (data.code === "ADDRESS_NEEDS_CONFIRMATION") {
          return {
            status: "ambiguous",
            candidates: (data.alternatives ?? []).map((a) => ({
              jurisdiction: a.jurisdiction ?? a.name ?? "unknown",
              matchDetail: "OpenTaxRate alternative",
            })),
          };
        }
        return { status: "error", message: data.error || `OpenTaxRate returned HTTP ${res.status}.` };
      }

      if (data.match !== "map") {
        return {
          status: "not_found",
          reason: `OpenTaxRate could only resolve this to a "${data.match ?? "unknown"}" match, not a street-level placement -- declining rather than risking a wrong rate.`,
        };
      }

      const state = shipTo.state.trim().toUpperCase();
      const jurisdiction = state === "FL" ? flJurisdiction(data.parts ?? []) : nyJurisdiction(data.parts ?? []);
      if (!jurisdiction) {
        return { status: "not_found", reason: "OpenTaxRate's response didn't include a county or city part to resolve a jurisdiction from." };
      }

      return {
        status: "ok",
        state: state as "FL" | "NY",
        jurisdiction,
        matchDetail: `OpenTaxRate geocoded match -> ${(data.parts ?? []).map((p) => `${p.kind}:${p.name}`).join(", ")}`,
        lookupMethod: "opentaxrate-hosted-v1",
        lookupVersion: LOOKUP_VERSION,
        dataVersion: LOOKUP_VERSION,
      };
    },
  };
}
