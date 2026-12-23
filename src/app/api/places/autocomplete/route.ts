import { NextResponse } from "next/server";

interface PlacePrediction {
  placeId?: string;
  text?: { text?: string };
  structuredFormat?: { mainText?: { text?: string }; secondaryText?: { text?: string } };
}

/**
 * Public (not staff-gated): proxies Google's Places Autocomplete so the
 * API key never reaches the browser. Returns an empty suggestion list
 * (not an error) whenever the key isn't configured or Google's call
 * fails, so the checkout form's address field just behaves like a plain
 * text input instead of breaking.
 */
export async function POST(request: Request) {
  const apiKey = process.env.GOOGLE_PLACES_API_KEY;
  if (!apiKey) return NextResponse.json({ ok: true, suggestions: [] });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "The request could not be read." }, { status: 400 });
  }

  const input = typeof body.input === "string" ? body.input.trim().slice(0, 200) : "";
  const sessionToken = typeof body.sessionToken === "string" ? body.sessionToken.slice(0, 100) : undefined;
  if (input.length < 4) return NextResponse.json({ ok: true, suggestions: [] });

  try {
    const res = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey },
      body: JSON.stringify({ input, includedRegionCodes: ["us"], sessionToken }),
    });
    if (!res.ok) {
      console.error("[places autocomplete]", res.status, await res.text());
      return NextResponse.json({ ok: true, suggestions: [] });
    }
    const data = (await res.json()) as { suggestions?: Array<{ placePrediction?: PlacePrediction }> };
    const suggestions = (data.suggestions ?? [])
      .map((s) => s.placePrediction)
      .filter((p): p is PlacePrediction => !!p?.placeId)
      .map((p) => ({
        placeId: p.placeId!,
        mainText: p.structuredFormat?.mainText?.text ?? p.text?.text ?? "",
        secondaryText: p.structuredFormat?.secondaryText?.text ?? "",
      }));
    return NextResponse.json({ ok: true, suggestions });
  } catch (error) {
    console.error("[places autocomplete]", error);
    return NextResponse.json({ ok: true, suggestions: [] });
  }
}
