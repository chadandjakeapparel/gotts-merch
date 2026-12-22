import { db } from "@/lib/portal/db";

/**
 * One-off: dumps design_products and custom_designs before they're dropped
 * as part of removing the in-house custom designer. Authenticated by a
 * secret rather than a staff session since this is being pulled directly,
 * not from a browser. Delete this route once the export is done.
 */
export async function GET(request: Request) {
  const expected = process.env.DATA_EXPORT_SECRET;
  if (!expected || request.headers.get("authorization") !== `Bearer ${expected}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  const sql = await db();
  const [designProducts, customDesigns] = await Promise.all([
    sql`select * from design_products order by id`,
    sql`select * from custom_designs order by id`,
  ]);
  return Response.json({ design_products: designProducts, custom_designs: customDesigns });
}
