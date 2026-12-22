import { pushDesignerPricingToLovable } from "@/lib/portal/designer-pricing";

/**
 * Daily scheduled push of the portal's pricing config into the Lovable
 * designer's Supabase (see vercel.json). Authenticated by CRON_SECRET
 * rather than a staff session, since the caller isn't a logged-in browser --
 * same convention as /api/cron/sync-mercury.
 */
export async function GET(request: Request) {
  const expected = process.env.CRON_SECRET;
  if (!expected || request.headers.get("authorization") !== `Bearer ${expected}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  const result = await pushDesignerPricingToLovable();
  return Response.json(result);
}
