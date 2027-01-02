import type { Sql } from "postgres";
import { drawingSides } from "@/lib/designer-catalog";

const SEED_NAME = "shatterproof-cup-v1";
const ID = "shatterproof-cup";

/**
 * The first drinkware item, added once. It has no price yet, so it reads
 * "Coming soon" until staff enter one. Runs in the database start-up chain, so
 * it must use the connection it is given; anything staff later change stays.
 */
export async function seedShatterproofCup(sql: Sql): Promise<void> {
  await sql.begin(async (tx) => {
    const [first] = await tx`insert into app_seeds (name) values (${SEED_NAME}) on conflict do nothing returning name`;
    if (!first) return;
    const [added] = await tx`
      insert into designer_products (id, name, category, description, sizes, sides, tags, decoration)
      values (${ID}, 'Shatterproof Cup', 'Drinkware', 'Frosted shatterproof cup', ${tx.json(["12 oz", "16 oz", "20 oz"])},
        ${tx.json(JSON.parse(JSON.stringify(drawingSides("cup"))))}, ${tx.json([])}, 'Printed')
      on conflict (id) do nothing
      returning id`;
    if (!added) return;
    await tx`
      insert into designer_product_colors (product_id, color_id, name, hex, sort_order)
      values (${ID}, 'frosted', 'Frosted', '#eef2f4', 0)
      on conflict (product_id, color_id) do nothing`;
    await tx`
      insert into designer_product_overrides (product_id, tax_category)
      values (${ID}, 'drinkware')
      on conflict (product_id) do nothing`;
  });
}
