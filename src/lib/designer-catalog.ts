export type SideId = "front" | "back" | "left-chest" | "left-sleeve" | "right-sleeve";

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
  /**
   * Real photos for specific colors, keyed by ProductColor id. Any color
   * without an entry here falls back to `image`, tinted to match (see
   * Stage's color-matrix filter) -- so colors can be filled in gradually.
   */
  images?: Partial<Record<string, string>>;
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
}

const APPAREL_COLORS: ProductColor[] = [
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

export const PRODUCTS: [Product, ...Product[]] = [
  {
    id: "tee",
    name: "Classic T-Shirt",
    category: "Apparel",
    description: "Everyday cotton crew neck",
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
        id: "left-chest",
        label: "Left Chest",
        image: "/products/tee-front.svg",
        printArea: { left: 54, top: 21, width: 14, height: 14 },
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
      {
        id: "back",
        label: "Back",
        image: "/products/tee-back.svg",
        printArea: { left: 31, top: 20, width: 38, height: 54 },
      },
    ],
  },
  {
    id: "longsleeve",
    name: "Long Sleeve Tee",
    category: "Apparel",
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
        id: "left-chest",
        label: "Left Chest",
        image: "/products/longsleeve-front.svg",
        printArea: { left: 53, top: 19, width: 11, height: 14 },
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
      {
        id: "back",
        label: "Back",
        image: "/products/longsleeve-back.svg",
        printArea: { left: 35, top: 18, width: 30, height: 54 },
      },
    ],
  },
  {
    id: "crew",
    name: "Crewneck Sweatshirt",
    category: "Apparel",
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
        id: "left-chest",
        label: "Left Chest",
        image: "/products/crew-front.svg",
        printArea: { left: 54, top: 21, width: 13, height: 13 },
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
      {
        id: "back",
        label: "Back",
        image: "/products/crew-back.svg",
        printArea: { left: 33, top: 22, width: 34, height: 48 },
      },
    ],
  },
  {
    id: "hoodie",
    name: "Pullover Hoodie",
    category: "Apparel",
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
        id: "left-chest",
        label: "Left Chest",
        image: "/products/hoodie-front.svg",
        printArea: { left: 53, top: 39, width: 12, height: 12 },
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
      {
        id: "back",
        label: "Back",
        image: "/products/hoodie-back.svg",
        printArea: { left: 33, top: 34, width: 34, height: 44 },
      },
    ],
  },
];

/** Product types planned next; shown in the picker so customers know they are coming. */
export const UPCOMING_CATEGORIES = ["Notebooks", "Pens", "Water Bottles"];

export function getProduct(id: string): Product {
  return PRODUCTS.find((p) => p.id === id) ?? PRODUCTS[0];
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
 * Which image to show a side in at a given color: a dedicated photo if one
 * exists, else the shared base image (the caller tints it to match).
 */
export function getSideImage(side: ProductSide, colorId: string): { src: string; tinted: boolean } {
  const dedicated = side.images?.[colorId];
  return dedicated ? { src: dedicated, tinted: false } : { src: side.image, tinted: true };
}

/** True when a hex colour is dark enough that light ink reads better on it. */
export function isDark(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b < 140;
}
