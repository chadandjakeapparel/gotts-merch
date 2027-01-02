export type SideId = "front" | "back" | "left-sleeve" | "right-sleeve";

/** Printable region as percentages of the (square) product image. */
export interface PrintArea {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ProductSide {
  id: SideId;
  label: string;
  image: string;
  printArea: PrintArea;
}

export interface ProductColor {
  id: string;
  name: string;
  hex: string;
}

export interface Product {
  id: string;
  name: string;
  category: string;
  description: string;
  sizes: string[];
  colors: ProductColor[];
  sides: [ProductSide, ...ProductSide[]];
  /** Which filters on the product page show this item; see PRODUCT_TYPES. */
  tags?: string[];
  /** How the artwork is applied; see DECORATION_TYPES. */
  decoration?: Decoration;
  /** Vendor SKU and brand, shown to customers too (via customerSku() for the item number) -- unset on a product until staff fill them in. */
  itemNumber?: string;
  brand?: string;
  /** Sales tax category (see lib/portal/sales-tax.ts TAX_CATEGORIES) -- staff-facing only, feeds the tax calculation engine. Unset means not yet mapped, not "not taxable". */
  taxCategory?: string;
}

/** How a product's item number should read to a customer -- staff enter and see it exactly as typed; customers always see it with "GM" in front. */
export function customerSku(itemNumber: string | undefined): string {
  return itemNumber ? `GM${itemNumber}` : "";
}

/** Default color list for a new apparel product -- staff can rename/add/remove from it afterward, same as the built-in products. */
export const APPAREL_COLORS: ProductColor[] = [
  { id: "white", name: "White", hex: "#ffffff" },
  { id: "black", name: "Black", hex: "#242426" },
  { id: "heather", name: "Heather Grey", hex: "#a3a7ad" },
  { id: "navy", name: "Navy", hex: "#232f4e" },
  { id: "royal", name: "Royal Blue", hex: "#2a51c4" },
  { id: "sky", name: "Sky Blue", hex: "#a8cdea" },
  { id: "red", name: "Red", hex: "#c8302e" },
  { id: "maroon", name: "Maroon", hex: "#6f2231" },
  { id: "forest", name: "Forest Green", hex: "#245c3f" },
  { id: "gold", name: "Gold", hex: "#f0b63a" },
  { id: "sand", name: "Sand", hex: "#dbcaa8" },
  { id: "pink", name: "Pink", hex: "#f3aac2" },
  { id: "purple", name: "Purple", hex: "#5d3f94" },
];

const APPAREL_SIZES = ["S", "M", "L", "XL", "2XL", "3XL"];

/** Every size a product's "Available Sizes" picker can choose from, smallest to largest -- a product only needs the run it actually comes in (e.g. XS-XL vs. S-3XL). */
export const SIZE_OPTIONS = ["XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL", "OS"];

/** What staff can file a product under. Apparel comes in garment sizes; everything else in whatever options it is sold in ("12 oz", "16 oz"). */
export const CATEGORIES = ["Apparel", "Drinkware", "Bags", "Other"];

export function isApparel(category: string): boolean {
  return category.trim().toLowerCase() === "apparel";
}

/**
 * A product's sizes from loosely typed input. Apparel keeps only the known
 * garment sizes, smallest first, so a typo doesn't become a size. Anything
 * else keeps what was typed, in that order.
 */
export function cleanSizeList(values: readonly unknown[], category: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const typed = String(value).trim().replace(/\s+/g, " ").slice(0, 20);
    const standard = SIZE_OPTIONS.find((s) => s.toLowerCase() === typed.toLowerCase());
    const size = standard ?? typed;
    if (!size || seen.has(size.toLowerCase()) || (isApparel(category) && !standard)) continue;
    seen.add(size.toLowerCase());
    out.push(size);
  }
  if (isApparel(category)) out.sort((a, b) => SIZE_OPTIONS.indexOf(a) - SIZE_OPTIONS.indexOf(b));
  return out.slice(0, 12);
}

/** What a customer enters quantities against. A product that comes only one way has a single line. */
export function productSizes(product: Pick<Product, "sizes">): string[] {
  return product.sizes.length ? product.sizes : ["OS"];
}

export function sizeLabel(product: Pick<Product, "sizes">, size: string): string {
  return product.sizes.length ? size : "Quantity";
}

/** Whether staff can give each size its own price, as opposed to apparel's shared extra charge for big sizes. */
export function pricedBySize(product: Pick<Product, "category" | "sizes">): boolean {
  return !isApparel(product.category) && product.sizes.length > 0;
}

/** The plain drawings a non-apparel product can start with, until it has a real photo. */
export const DRAWINGS = {
  cup: "Cup / tumbler",
  mug: "Mug",
  bottle: "Bottle",
  tote: "Tote bag",
  item: "Other (plain)",
} as const;
export type Drawing = keyof typeof DRAWINGS;

const DRAWING_AREAS: Record<Drawing, { front: PrintArea; back?: PrintArea }> = {
  cup: { front: { left: 36, top: 32, width: 28, height: 38 }, back: { left: 36, top: 32, width: 28, height: 38 } },
  mug: { front: { left: 31, top: 34, width: 32, height: 36 }, back: { left: 37, top: 34, width: 32, height: 36 } },
  bottle: { front: { left: 39, top: 44, width: 22, height: 34 }, back: { left: 39, top: 44, width: 22, height: 34 } },
  tote: { front: { left: 32, top: 47, width: 36, height: 34 }, back: { left: 32, top: 47, width: 36, height: 34 } },
  item: { front: { left: 30, top: 30, width: 40, height: 40 } },
};

export function defaultDrawing(category: string): Drawing {
  const c = category.trim().toLowerCase();
  return c === "drinkware" ? "cup" : c === "bags" ? "tote" : "item";
}

/** The sides, pictures and print boxes that go with a drawing. */
export function drawingSides(drawing: Drawing): [ProductSide, ...ProductSide[]] {
  const { front, back } = DRAWING_AREAS[drawing];
  const first: ProductSide = { id: "front", label: "Front", image: `/products/${drawing}-front.svg`, printArea: front };
  return back ? [first, { id: "back", label: "Back", image: `/products/${drawing}-back.svg`, printArea: back }] : [first];
}

/** The item types a product can be tagged with, in the order the product page lists them. */
export const PRODUCT_TYPES = [
  "Activewear",
  "Sweatshirts & Hoodies",
  "Hats",
  "Business Apparel",
  "Workwear & Uniforms",
  "Polo Shirts",
  "Jerseys",
  "Pants & Shorts",
];

/** Known tags from a loosely typed list, in the standard order. */
export function cleanTags(values: readonly unknown[]): string[] {
  const wanted = new Set(values.map((v) => String(v).trim().toLowerCase()));
  return PRODUCT_TYPES.filter((t) => wanted.has(t.toLowerCase()));
}

export const DECORATION_TYPES = ["Printed", "Embroidered", "Engraved", "Embossed"] as const;
export type Decoration = (typeof DECORATION_TYPES)[number];

/** A decoration type from loosely typed input, or nothing if it isn't one. */
export function cleanDecoration(value: unknown): Decoration | undefined {
  const wanted = String(value ?? "").trim().toLowerCase();
  return DECORATION_TYPES.find((d) => d.toLowerCase() === wanted);
}

/** The product the designer (and the server-side page that loads its initial image/print-area data) starts on when no saved design says otherwise. */
export const DEFAULT_PRODUCT_ID = "tee";

export const PRODUCTS: [Product, ...Product[]] = [
  {
    id: "tee",
    name: "Classic T-Shirt",
    category: "Apparel",
    description: "Everyday cotton crew neck",
    tags: [],
    decoration: "Printed",
    sizes: APPAREL_SIZES,
    colors: APPAREL_COLORS,
    sides: [
      {
        id: "front",
        label: "Front",
        image: "/products/tee-front.svg",
        printArea: { left: 31, top: 24, width: 38, height: 50 },
      },
      {
        id: "back",
        label: "Back",
        image: "/products/tee-back.svg",
        printArea: { left: 31, top: 20, width: 38, height: 54 },
      },
      {
        id: "left-sleeve",
        label: "Left Sleeve",
        image: "/products/tee-front.svg",
        printArea: { left: 74, top: 26, width: 10, height: 10 },
      },
      {
        id: "right-sleeve",
        label: "Right Sleeve",
        image: "/products/tee-front.svg",
        printArea: { left: 16, top: 26, width: 10, height: 10 },
      },
    ],
  },
  {
    id: "longsleeve",
    name: "Long Sleeve Tee",
    category: "Apparel",
    decoration: "Printed",
    description: "Cotton crew neck with full sleeves",
    sizes: APPAREL_SIZES,
    colors: APPAREL_COLORS,
    sides: [
      {
        id: "front",
        label: "Front",
        image: "/products/longsleeve-front.svg",
        printArea: { left: 35, top: 22, width: 30, height: 50 },
      },
      {
        id: "back",
        label: "Back",
        image: "/products/longsleeve-back.svg",
        printArea: { left: 35, top: 18, width: 30, height: 54 },
      },
      {
        id: "left-sleeve",
        label: "Left Sleeve",
        image: "/products/longsleeve-front.svg",
        printArea: { left: 77, top: 38, width: 9, height: 12 },
      },
      {
        id: "right-sleeve",
        label: "Right Sleeve",
        image: "/products/longsleeve-front.svg",
        printArea: { left: 14, top: 38, width: 9, height: 12 },
      },
    ],
  },
  {
    id: "crew",
    name: "Crewneck Sweatshirt",
    category: "Apparel",
    decoration: "Printed",
    tags: ["Sweatshirts & Hoodies"],
    description: "Midweight fleece with ribbed cuffs",
    sizes: APPAREL_SIZES,
    colors: APPAREL_COLORS,
    sides: [
      {
        id: "front",
        label: "Front",
        image: "/products/crew-front.svg",
        printArea: { left: 33, top: 24, width: 34, height: 46 },
      },
      {
        id: "back",
        label: "Back",
        image: "/products/crew-back.svg",
        printArea: { left: 33, top: 22, width: 34, height: 48 },
      },
      {
        id: "left-sleeve",
        label: "Left Sleeve",
        image: "/products/crew-front.svg",
        printArea: { left: 75, top: 27, width: 10, height: 10 },
      },
      {
        id: "right-sleeve",
        label: "Right Sleeve",
        image: "/products/crew-front.svg",
        printArea: { left: 15, top: 27, width: 10, height: 10 },
      },
    ],
  },
  {
    id: "hoodie",
    name: "Pullover Hoodie",
    category: "Apparel",
    decoration: "Printed",
    tags: ["Sweatshirts & Hoodies"],
    description: "Fleece hoodie with front pocket",
    sizes: APPAREL_SIZES,
    colors: APPAREL_COLORS,
    sides: [
      {
        id: "front",
        label: "Front",
        image: "/products/hoodie-front.svg",
        printArea: { left: 34, top: 40, width: 32, height: 17 },
      },
      {
        id: "back",
        label: "Back",
        image: "/products/hoodie-back.svg",
        printArea: { left: 33, top: 34, width: 34, height: 44 },
      },
      {
        id: "left-sleeve",
        label: "Left Sleeve",
        image: "/products/hoodie-front.svg",
        printArea: { left: 74, top: 42, width: 10, height: 10 },
      },
      {
        id: "right-sleeve",
        label: "Right Sleeve",
        image: "/products/hoodie-front.svg",
        printArea: { left: 16, top: 42, width: 10, height: 10 },
      },
    ],
  },
];

/** Product types planned next; shown in the picker so customers know they are coming. */
export const UPCOMING_CATEGORIES = ["Notebooks", "Pens", "Water Bottles"];

/** Looks up a product by id out of whatever list is in play -- the built-in PRODUCTS for most callers, or the full catalog (built-in + staff-added) once that's loaded. Falls back to the first entry so a stale/removed id never crashes the designer mid-session. */
export function getProduct(products: readonly Product[], id: string): Product {
  return products.find((p) => p.id === id) ?? products[0];
}

export function getSide(product: Product, side: SideId): ProductSide {
  return product.sides.find((s) => s.id === side) ?? product.sides[0];
}

export function getColor(product: Product, colorId: string): ProductColor {
  return (
    product.colors.find((c) => c.id === colorId) ??
    product.colors[0] ?? { id: "white", name: "White", hex: "#ffffff" }
  );
}

/**
 * Where a dedicated real photo for this side at this color would live, by
 * naming convention: the base (placeholder) image's name with the color id
 * appended, always as a .png -- e.g. "/products/tee-front.svg" + "navy" ->
 * "/products/tee-front-navy.png". No code change needed to add one: drop a
 * correctly-named file in `public/products` and Stage picks it up; if it's
 * not there yet, Stage's onError falls back to tinting the placeholder.
 *
 * Left/Right Sleeve share their base image with Front (the sleeve box just
 * sits in a different spot on the same photo), so their id is folded into
 * the key too -- otherwise a sleeve photo would collide with Front's.
 */
export function sidePhotoUrl(side: ProductSide, colorId: string): string {
  const base = side.image.replace(/\.[a-z0-9]+$/i, "");
  const suffix = side.id === "front" || side.id === "back" ? "" : `-${side.id}`;
  return `${base}${suffix}-${colorId}.png`;
}

/**
 * Key for a staff-uploaded override photo, kept in the "Product Designer"
 * file cabinet -- product-scoped, unlike sidePhotoUrl above: every
 * staff-created product
 * defaults to the exact same placeholder image path (see
 * designer-catalog-db.ts's APPAREL_DEFAULT_SIDES/OTHER_DEFAULT_SIDES), so a
 * key derived from that path alone would collide across different products
 * the moment more than one of them got a real photo uploaded for the same
 * side/color. This is the actual override lookup key everywhere; sidePhotoUrl
 * stays only for the separate "guess a hand-dropped file in public/products"
 * fallback, which is keyed by filename convention, not by product.
 */
export function uploadedPhotoKey(productId: string, side: ProductSide, colorId: string): string {
  return `${productId}:${side.id}:${colorId}`;
}

/** True when a hex colour is dark enough that light ink reads better on it. */
export function isDark(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b < 140;
}
