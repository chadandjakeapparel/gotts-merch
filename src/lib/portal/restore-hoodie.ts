import type { Sql } from "postgres";

const SEED_NAME = "restore-hoodie-v1";

/**
 * One-time correction: the built-in Pullover Hoodie was renamed "Shatterproof
 * Cup" before the designer could sell cups. Puts back its name, item number,
 * tax category and filter tag, and does nothing if staff already renamed it.
 * Runs in the database start-up chain, so it must use the connection it is given.
 */
export async function restoreRenamedHoodie(sql: Sql): Promise<void> {
  await sql.begin(async (tx) => {
    const [first] = await tx`insert into app_seeds (name) values (${SEED_NAME}) on conflict do nothing returning name`;
    if (!first) return;
    // A blank name and null tags let the built-in product's own show again.
    const restored = await tx`
      update designer_product_overrides set
        name = '',
        item_number = case when item_number = '5000_Antique Cherry Red_Model_Back' then '' else item_number end,
        tax_category = 'clothing',
        tags = case when tags = '[]'::jsonb then null else tags end,
        updated_at = now()
      where product_id = 'hoodie' and name = 'Shatterproof Cup'
      returning product_id`;
    console.log(`[restore-hoodie] restored ${restored.length}`);
  });
}
