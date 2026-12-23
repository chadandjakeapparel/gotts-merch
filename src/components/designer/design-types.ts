import type { SideId } from "@/lib/designer-catalog";

/** Design coordinates: the print area is always UNIT_WIDTH units wide. */
export const UNIT_WIDTH = 1000;

interface BaseEl {
  id: string;
  /** Centre of the element in print-area units. */
  x: number;
  y: number;
  rotation: number;
  /** Font size for text, width for art and images, in print-area units. */
  size: number;
}

export type TextEl = BaseEl & {
  type: "text";
  text: string;
  font: string;
  color: string;
  bold: boolean;
  italic: boolean;
};
export type ArtEl = BaseEl & { type: "art"; art: string; color: string };
export type ImageEl = BaseEl & { type: "image"; src: string; aspect: number; name: string };
export type DesignEl = TextEl | ArtEl | ImageEl;

export interface Design {
  productId: string;
  colorId: string;
  sides: Record<SideId, DesignEl[]>;
}

export type Transform = Partial<Pick<BaseEl, "x" | "y" | "rotation" | "size">>;

export function mapEl(design: Design, side: SideId, id: string, fn: (el: DesignEl) => DesignEl): Design {
  return {
    ...design,
    sides: { ...design.sides, [side]: design.sides[side].map((el) => (el.id === id ? fn(el) : el)) },
  };
}

export function setSide(design: Design, side: SideId, els: DesignEl[]): Design {
  return { ...design, sides: { ...design.sides, [side]: els } };
}

/** The distinct ink colours a side's text/art elements use, plus whether it has a full-colour photo. */
export function detectSideColors(els: DesignEl[]): { colors: string[]; hasImage: boolean } {
  const colors = new Set<string>();
  let hasImage = false;
  for (const el of els) {
    if (el.type === "image") hasImage = true;
    else if (el.type === "art" || el.text.trim()) colors.add(el.color.toLowerCase());
  }
  return { colors: [...colors], hasImage };
}

/** Ink colours a side needs: each distinct colour counts once, a photo counts as full colour. */
export function countInkColors(els: DesignEl[], fullColor: number): number {
  const { colors, hasImage } = detectSideColors(els);
  return hasImage ? fullColor : colors.length;
}

export const newId = () => Math.random().toString(36).slice(2, 10);
