import type { SideId } from "@/lib/designer-catalog";
import type { ImageEdit } from "./image-edit";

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

export type TextEffect = "none" | "drop" | "glow" | "echo" | "outline" | "background" | "splice" | "hollow" | "neon" | "glitch";

export type TextEl = BaseEl & {
  type: "text";
  text: string;
  font: string;
  color: string;
  bold: boolean;
  italic: boolean;
  effect?: TextEffect;
  /** Second color used by most effects; see effectColorOf for the default. */
  effectColor?: string;
  /** The glitch effect's other color. */
  effectColor2?: string;
  /** Strength of the effect, 0 to 100. */
  amount?: number;
  /** Bend of the line, -100 (smile) to 100 (arch). */
  curve?: number;
  /** Extra room between letters, as a percentage of the text size. */
  spacing?: number;
};
export type ArtEl = BaseEl & { type: "art"; art: string; color: string; border?: ImageEdit["border"] };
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

export const GLITCH_COLORS = ["#19d3da", "#ff2bd6"] as const;

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** The pale middle of a neon letter. */
export const paleOf = (hex: string) => `#${channels(hex).map((n) => Math.round(n + (255 - n) * 0.78).toString(16).padStart(2, "0")).join("")}`;

/** The effect's color: the shopper's choice, or one that suits the effect. */
export function effectColorOf(el: TextEl): string {
  if (el.effectColor) return el.effectColor;
  if (el.effect === "glitch") return GLITCH_COLORS[0];
  if (el.effect === "drop") return "#000000";
  if (el.effect === "outline" || el.effect === "splice" || el.effect === "background") {
    const [r, g, b] = channels(el.color) as [number, number, number];
    return 0.299 * r + 0.587 * g + 0.114 * b < 128 ? "#f3c035" : "#000000";
  }
  return el.color;
}

/** The two colors peeking out either side of glitched text. */
export const glitchColorsOf = (el: TextEl): [string, string] => [effectColorOf(el), el.effectColor2 ?? GLITCH_COLORS[1]];

/** Every ink a piece of text needs, effects included. */
function textInks(el: TextEl): string[] {
  switch (el.effect ?? "none") {
    case "none":
    case "hollow":
      return [el.color];
    case "glitch":
      return [el.color, ...glitchColorsOf(el)];
    case "neon":
      return [paleOf(el.color), effectColorOf(el)];
    default:
      return [el.color, effectColorOf(el)];
  }
}

/** The distinct ink colours a side's text/art elements use, plus any uploaded photos on it. */
export function detectSideColors(els: DesignEl[]): { colors: string[]; imageSrcs: string[] } {
  const colors = new Set<string>();
  const imageSrcs: string[] = [];
  for (const el of els) {
    if (el.type === "image") imageSrcs.push(el.src);
    else if (el.type === "art" || el.text.trim()) {
      for (const color of el.type === "art" ? [el.color, ...(el.border ? [el.border.color] : [])] : textInks(el)) {
        const hex = color.toLowerCase();
        // Designs saved with the earlier near-black are the same ink as Black, not a second color.
        colors.add(hex === "#111111" ? "#000000" : hex);
      }
    }
  }
  return { colors: [...colors], imageSrcs };
}

/** Ink colours a side needs: each distinct colour counts once, a photo counts as full colour. */
export function countInkColors(els: DesignEl[], fullColor: number): number {
  const { colors, imageSrcs } = detectSideColors(els);
  return imageSrcs.length > 0 ? fullColor : colors.length;
}

export const newId = () => Math.random().toString(36).slice(2, 10);
