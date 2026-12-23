import { NextResponse } from "next/server";

interface AddressComponent {
  longText?: string;
  shortText?: string;
  types?: string[];
}

/** Public (not staff-gated): resolves a Place ID from /api/places/autocomplete into a structured US address. */
export async function POST(request: Request) {
  const apiKey = process.env.GOOGLE_PLACES_API_KEY;
  if (!apiKey) return NextResponse.json({ ok: false, error: "Address lookup isn't configured." }, { status: 501 });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "The request could not be read." }, { status: 400 });
  }

  const placeId = typeof body.placeId === "string" ? body.placeId.trim().slice(0, 200) : "";
  const sessionToken = typeof body.sessionToken === "string" ? body.sessionToken.slice(0, 100) : undefined;
  if (!placeId) return NextResponse.json({ ok: false, error: "Missing placeId." }, { status: 400 });

  try {
    const url = new URL(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`);
    if (sessionToken) url.searchParams.set("sessionToken", sessionToken);
    const res = await fetch(url, {
      headers: { "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": "addressComponents" },
    });
    if (!res.ok) {
      console.error("[places details]", res.status, await res.text());
      return NextResponse.json({ ok: false, error: "Couldn't look up that address." }, { status: 502 });
    }
    const data = (await res.json()) as { addressComponents?: AddressComponent[] };
    const components = data.addressComponents ?? [];
    const find = (type: string) => components.find((c) => c.types?.includes(type));
    const streetNumber = find("street_number")?.longText ?? "";
    const route = find("route")?.longText ?? "";
    const city = find("locality")?.longText ?? find("sublocality")?.longText ?? find("postal_town")?.longText ?? "";
    const state = find("administrative_area_level_1")?.shortText ?? "";
    const zip = find("postal_code")?.longText ?? "";
    const country = find("country")?.shortText ?? "US";

    return NextResponse.json({
      ok: true,
      address: { line1: [streetNumber, route].filter(Boolean).join(" "), city, state, zip, country },
    });
  } catch (error) {
    console.error("[places details]", error);
    return NextResponse.json({ ok: false, error: "Couldn't look up that address." }, { status: 500 });
  }
}
