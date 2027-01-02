import type { Sql } from "postgres";
import type { Decoration, ProductSide } from "@/lib/designer-catalog";

/**
 * 125 stand-in catalog items, added once so the product page and its filters
 * have something to show. Staff rename them, set item numbers, photos and
 * prices as real styles take their place; until one has a price it reads
 * "Coming soon" and can't be ordered.
 */

const ACTIVE = "Activewear";
const SWEATS = "Sweatshirts & Hoodies";
const HATS = "Hats";
const BUSINESS = "Business Apparel";
const WORK = "Workwear & Uniforms";
const POLOS = "Polo Shirts";
const JERSEYS = "Jerseys";
const PANTS = "Pants & Shorts";

type Shape =
  | "tee" | "longsleeve" | "crew" | "hoodie" | "polo" | "shirt" | "jacket" | "tank" | "vest"
  | "apron" | "pants" | "shorts" | "cap" | "beanie" | "bucket" | "visor";

/** Name, drawing, and any tags beyond its group's. */
type Item = [string, Shape, ...string[]];

const GROUPS: [string, Item[]][] = [
  [ACTIVE, [
    ["Performance Tee", "tee"], ["Performance Long Sleeve", "longsleeve"], ["Moisture-Wicking Tank", "tank"],
    ["Training Tee", "tee"], ["Raglan Training Tee", "tee"], ["Compression Long Sleeve", "longsleeve"],
    ["Running Singlet", "tank"], ["Mesh Training Shirt", "tee"], ["Heathered Performance Tee", "tee"],
    ["Sun Shirt", "longsleeve"], ["Hooded Sun Shirt", "hoodie"], ["Quarter-Zip Training Top", "longsleeve"],
    ["Women's Performance Tank", "tank"], ["Youth Performance Tee", "tee"], ["Muscle Tee", "tank"],
    ["Performance V-Neck", "tee"],
  ]],
  [SWEATS, [
    ["Heavyweight Hoodie", "hoodie"], ["Midweight Hoodie", "hoodie"], ["Full-Zip Hoodie", "hoodie"],
    ["Lightweight Hoodie", "hoodie"], ["Youth Hoodie", "hoodie"], ["Women's Cropped Hoodie", "hoodie"],
    ["Garment-Dyed Hoodie", "hoodie"], ["Performance Hoodie", "hoodie", ACTIVE], ["Classic Crewneck", "crew"],
    ["Heavyweight Crewneck", "crew"], ["Youth Crewneck", "crew"], ["Garment-Dyed Crewneck", "crew"],
    ["Quarter-Zip Sweatshirt", "crew"], ["Sherpa-Lined Hoodie", "hoodie", WORK], ["Raglan Crewneck", "crew"],
    ["Sleeveless Hoodie", "hoodie", ACTIVE],
  ]],
  [HATS, [
    ["Structured Cap", "cap"], ["Unstructured Dad Hat", "cap"], ["Trucker Hat", "cap"], ["Snapback", "cap"],
    ["Flat Bill Cap", "cap"], ["Performance Cap", "cap", ACTIVE], ["Five-Panel Camper", "cap"],
    ["Visor", "visor", ACTIVE], ["Bucket Hat", "bucket"], ["Cuffed Beanie", "beanie"], ["Pom Beanie", "beanie"],
    ["Slouch Beanie", "beanie"], ["Rope Cap", "cap"], ["Fitted Cap", "cap"], ["Safety Cap", "cap", WORK],
    ["Wide Brim Sun Hat", "bucket", WORK],
  ]],
  [BUSINESS, [
    ["Oxford Button-Down", "shirt"], ["Poplin Dress Shirt", "shirt"], ["Twill Button-Up", "shirt"],
    ["Stretch Dress Shirt", "shirt"], ["Short Sleeve Button-Up", "shirt"], ["Chambray Shirt", "shirt"],
    ["Women's Blouse", "shirt"], ["Women's Oxford", "shirt"], ["Quarter-Zip Pullover", "longsleeve"],
    ["V-Neck Sweater", "crew"], ["Button Cardigan", "jacket"], ["Sweater Vest", "vest"],
    ["Soft Shell Jacket", "jacket"], ["Fleece Vest", "vest"], ["Dress Trousers", "pants", PANTS],
    ["Classic Blazer", "jacket"],
  ]],
  [WORK, [
    ["Work Shirt", "shirt"], ["Short Sleeve Work Shirt", "shirt"], ["Chef Coat", "jacket"], ["Bib Apron", "apron"],
    ["Waist Apron", "apron"], ["Server Vest", "vest"], ["Hi-Vis Safety Tee", "tee"], ["Hi-Vis Safety Vest", "vest"],
    ["Pocket Work Tee", "tee"], ["Duck Work Jacket", "jacket"], ["Rain Jacket", "jacket"], ["Coveralls", "pants"],
    ["Scrub Top", "tee"], ["Scrub Pants", "pants", PANTS], ["Work Hoodie", "hoodie", SWEATS],
    ["Security Polo", "polo", POLOS],
  ]],
  [POLOS, [
    ["Classic Piqué Polo", "polo"], ["Performance Polo", "polo", ACTIVE], ["Long Sleeve Polo", "polo"],
    ["Pocket Polo", "polo", WORK], ["Women's Piqué Polo", "polo"], ["Youth Polo", "polo"],
    ["Tipped Collar Polo", "polo", BUSINESS], ["Heathered Polo", "polo"], ["Jersey Knit Polo", "polo"],
    ["Snag-Resistant Polo", "polo", WORK], ["Golf Polo", "polo", ACTIVE], ["Color-Block Polo", "polo"],
    ["Striped Polo", "polo"], ["Mock Neck Golf Shirt", "tee", ACTIVE], ["Executive Polo", "polo", BUSINESS],
  ]],
  [JERSEYS, [
    ["Baseball Jersey", "tee"], ["Full-Button Baseball Jersey", "tee"], ["Raglan Baseball Tee", "longsleeve"],
    ["Basketball Jersey", "tank"], ["Reversible Basketball Jersey", "tank"], ["Football Jersey", "tee"],
    ["Soccer Jersey", "tee"], ["Hockey Jersey", "longsleeve"], ["Softball Jersey", "tee"],
    ["Volleyball Jersey", "tee"], ["Lacrosse Pinnie", "tank"], ["Cycling Jersey", "tee", ACTIVE],
    ["Practice Jersey", "tee"], ["Mesh Football Jersey", "tee"], ["Youth Soccer Jersey", "tee"],
  ]],
  [PANTS, [
    ["Fleece Joggers", "pants", SWEATS], ["Open-Bottom Sweatpants", "pants"], ["Performance Joggers", "pants", ACTIVE],
    ["Athletic Shorts", "shorts", ACTIVE], ["Mesh Shorts", "shorts", ACTIVE], ["Basketball Shorts", "shorts", ACTIVE],
    ["Compression Shorts", "shorts", ACTIVE], ["Golf Shorts", "shorts"], ["Golf Pants", "pants"],
    ["Chino Pants", "pants", BUSINESS], ["Chino Shorts", "shorts"], ["Work Pants", "pants", WORK],
    ["Cargo Shorts", "shorts", WORK], ["Leggings", "pants", ACTIVE], ["Baseball Pants", "pants", JERSEYS],
  ]],
];

type Area = [left: number, top: number, width: number, height: number];

/** The print area on each drawing, as percentages; shapes with no back entry are front only. */
const AREAS: Record<Shape, { front: Area; back?: Area }> = {
  tee: { front: [31, 24, 38, 50], back: [31, 20, 38, 54] },
  longsleeve: { front: [31, 24, 38, 50], back: [31, 20, 38, 54] },
  crew: { front: [31, 26, 38, 46], back: [31, 24, 38, 50] },
  hoodie: { front: [33, 27, 34, 26], back: [31, 26, 38, 48] },
  polo: { front: [56, 32, 13, 13], back: [31, 28, 38, 46] },
  shirt: { front: [55, 33, 14, 12], back: [31, 35, 38, 40] },
  jacket: { front: [55, 33, 14, 12], back: [31, 30, 38, 44] },
  tank: { front: [33, 36, 34, 40], back: [33, 30, 34, 46] },
  vest: { front: [55, 42, 13, 12], back: [33, 30, 34, 40] },
  apron: { front: [40, 32, 20, 24] },
  pants: { front: [35, 30, 11, 22], back: [54, 30, 11, 22] },
  shorts: { front: [32, 42, 14, 18], back: [54, 50, 13, 14] },
  cap: { front: [38, 32, 24, 18] },
  beanie: { front: [39, 62, 22, 11] },
  bucket: { front: [39, 33, 22, 13] },
  visor: { front: [38, 45, 24, 7] },
};

/** Structured and woven pieces are usually stitched; knits that take ink are printed. */
const STITCHED = new Set<Shape>(["polo", "shirt", "jacket", "vest", "apron", "cap", "beanie", "bucket", "visor"]);
const ALSO_STITCHED = new Set([
  "Quarter-Zip Pullover", "V-Neck Sweater", "Dress Trousers", "Golf Shorts", "Golf Pants", "Chino Pants", "Chino Shorts",
]);
const decorationFor = (name: string, shape: Shape): Decoration =>
  name !== "Hi-Vis Safety Vest" && (STITCHED.has(shape) || ALSO_STITCHED.has(name)) ? "Embroidered" : "Printed";

const APPAREL_SIZES = ["S", "M", "L", "XL", "2XL", "3XL"];
const ONE_SIZE = new Set<Shape>(["cap", "beanie", "bucket", "visor", "apron"]);
const STARTER_COLORS = [
  { id: "white", name: "White", hex: "#ffffff" },
  { id: "black", name: "Black", hex: "#242426" },
  { id: "navy", name: "Navy", hex: "#232f4e" },
  { id: "heather", name: "Heather Grey", hex: "#a3a7ad" },
];

function sidesFor(shape: Shape): ProductSide[] {
  const side = (id: "front" | "back", [left, top, width, height]: Area): ProductSide => ({
    id,
    label: id === "front" ? "Front" : "Back",
    image: `/products/${shape}-${id}.svg`,
    printArea: { left, top, width, height },
  });
  const { front, back } = AREAS[shape];
  return back ? [side("front", front), side("back", back)] : [side("front", front)];
}

export const PLACEHOLDER_PRODUCTS = GROUPS.flatMap(([group, items]) =>
  items.map(([name, shape, ...more]) => ({
    id: name.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, ""),
    name,
    tags: [group, ...more],
    decoration: decorationFor(name, shape),
    sizes: ONE_SIZE.has(shape) ? ["OS"] : APPAREL_SIZES,
    sides: sidesFor(shape),
  })),
);

const SEED_NAME = "placeholder-products-v1";

/** Runs in the database start-up chain, so it must use the connection it is given. Only ever seeds once: anything staff later change or remove stays that way. */
export async function seedPlaceholderProducts(sql: Sql): Promise<void> {
  await sql.begin(async (tx) => {
    const [first] = await tx`insert into app_seeds (name) values (${SEED_NAME}) on conflict do nothing returning name`;
    if (!first) return;
    const rows = PLACEHOLDER_PRODUCTS.map((p, i) => ({ ...p, position: i }));
    const added = await tx`
      insert into designer_products (id, name, category, description, sizes, sides, tags, decoration, created_at)
      select r.id, r.name, 'Apparel', '', r.sizes, r.sides, r.tags, r.decoration, now() + r.position * interval '1 millisecond'
      from jsonb_to_recordset(${tx.json(JSON.parse(JSON.stringify(rows)))})
        as r(id text, name text, sizes jsonb, sides jsonb, tags jsonb, decoration text, position int)
      on conflict (id) do nothing
      returning id`;
    for (const [order, color] of STARTER_COLORS.entries()) {
      await tx`
        insert into designer_product_colors (product_id, color_id, name, hex, sort_order)
        select id, ${color.id}, ${color.name}, ${color.hex}, ${order}
        from unnest(${added.map((r) => String(r.id))}::text[]) as id
        on conflict (product_id, color_id) do nothing`;
    }
  });
}
