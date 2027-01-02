/**
 * Draws curved text and text effects onto a canvas. The design screen, the
 * cart, proofs and decoration previews all use this, so they look the same.
 */
import { effectColorOf, GLITCH_COLORS, paleOf, type TextEl } from "./design-types";

export const fontOf = (el: TextEl) => `${el.italic ? "italic " : ""}${el.bold ? 700 : 400} ${el.size}px "${el.font}", sans-serif`;

/** Plain straight text is drawn as ordinary text; anything else needs this. */
export const isFancy = (el: TextEl) => Boolean(el.curve) || (el.effect ?? "none") !== "none";

/** A line of straight text, or one letter of a curved one. */
interface Glyph {
  text: string;
  line: number;
  x: number;
  y: number;
  turn: number;
  width: number;
}

/** Room each effect needs around the letters, as a share of the text size. */
const ROOM = { none: 0.08, drop: 0.35, glow: 0.65, echo: 0.4, outline: 0.15, background: 0.45, splice: 0.3, hollow: 0.12, neon: 0.65, glitch: 0.14 };

function layout(ctx: CanvasRenderingContext2D, el: TextEl) {
  ctx.font = fontOf(el);
  const lines = el.text.split("\n");
  const bend = ((el.curve ?? 0) / 100) * Math.PI * 1.8;
  const glyphs: Glyph[] = [];
  lines.forEach((text, line) => {
    const y = (line - (lines.length - 1) / 2) * el.size * 1.1;
    const total = ctx.measureText(text).width;
    if (!bend || !total) {
      glyphs.push({ text, line, x: 0, y, turn: 0, width: total });
      return;
    }
    const radius = total / bend;
    const letters = Array.from(text);
    letters.forEach((letter, i) => {
      const width = ctx.measureText(letter).width;
      const along = ctx.measureText(letters.slice(0, i).join("")).width + width / 2 - total / 2;
      const turn = along / radius;
      glyphs.push({ text: letter, line, x: radius * Math.sin(turn), y: y + radius * (1 - Math.cos(turn)), turn, width });
    });
  });

  let [x0, y0, x1, y1] = [0, 0, 0, 0];
  glyphs.forEach((g, i) => {
    const cos = Math.abs(Math.cos(g.turn));
    const sin = Math.abs(Math.sin(g.turn));
    const halfW = (g.width * cos + el.size * 1.1 * sin) / 2;
    const halfH = (g.width * sin + el.size * 1.1 * cos) / 2;
    x0 = i ? Math.min(x0, g.x - halfW) : g.x - halfW;
    x1 = i ? Math.max(x1, g.x + halfW) : g.x + halfW;
    y0 = i ? Math.min(y0, g.y - halfH) : g.y - halfH;
    y1 = i ? Math.max(y1, g.y + halfH) : g.y + halfH;
  });
  for (const g of glyphs) {
    g.x -= (x0 + x1) / 2;
    g.y -= (y0 + y1) / 2;
  }
  const room = el.size * ROOM[el.effect ?? "none"];
  const inner = { width: Math.max(1, x1 - x0), height: Math.max(1, y1 - y0) };
  return { glyphs, inner, width: inner.width + room * 2, height: inner.height + room * 2 };
}

/** The space curved or decorated text takes up, in print-area units. */
export function textBox(el: TextEl): { width: number; height: number } {
  const { width, height } = layout(document.createElement("canvas").getContext("2d")!, el);
  return { width, height };
}

/** The text on its own canvas, centred. `scale` is canvas pixels per print-area unit. */
export function renderText(el: TextEl, scale: number) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const { glyphs, inner, width, height } = layout(ctx, el);
  const px = Math.min(scale, 4096 / width, 4096 / height);
  canvas.width = Math.max(1, Math.ceil(width * px));
  canvas.height = Math.max(1, Math.ceil(height * px));
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.scale(px, px);
  ctx.font = fontOf(el);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  const size = el.size;
  const strength = (el.amount ?? 50) / 100;
  const effect = el.effect ?? "none";
  const second = effectColorOf(el);

  const letters = (mode: "fill" | "stroke", color: string, dx = 0, dy = 0) => {
    ctx.fillStyle = ctx.strokeStyle = color;
    for (const g of glyphs) {
      ctx.save();
      ctx.translate(g.x + dx, g.y + dy);
      ctx.rotate(g.turn);
      if (mode === "fill") ctx.fillText(g.text, 0, 0);
      else ctx.strokeText(g.text, 0, 0);
      ctx.restore();
    }
  };
  // Blur isn't affected by the canvas scale, so it is given in pixels.
  const glow = (color: string, reach: number) => {
    ctx.shadowColor = color;
    ctx.shadowBlur = reach * px;
  };
  const noGlow = () => glow("transparent", 0);
  /** Only the part of a stroke outside the letters, leaving the middle see-through. */
  const rim = (color: string, thickness: number, dx = 0, dy = 0) => {
    ctx.lineWidth = thickness * 2;
    letters("stroke", color, dx, dy);
    ctx.globalCompositeOperation = "destination-out";
    letters("fill", "#000", dx, dy);
    ctx.globalCompositeOperation = "source-over";
  };

  if (effect === "drop") {
    const away = size * (0.02 + 0.18 * strength);
    ctx.globalAlpha = 0.5;
    glow(second, size * 0.08);
    letters("fill", second, away, away);
    noGlow();
    ctx.globalAlpha = 1;
    letters("fill", el.color);
  } else if (effect === "glow") {
    glow(second, size * (0.08 + 0.4 * strength));
    letters("fill", second);
    letters("fill", second);
    noGlow();
    letters("fill", el.color);
  } else if (effect === "echo") {
    const away = size * (0.02 + 0.14 * strength);
    ctx.globalAlpha = 0.25;
    letters("fill", second, away * 2, away * 2);
    ctx.globalAlpha = 0.5;
    letters("fill", second, away, away);
    ctx.globalAlpha = 1;
    letters("fill", el.color);
  } else if (effect === "outline") {
    ctx.lineWidth = size * (0.03 + 0.14 * strength);
    letters("stroke", second);
    letters("fill", el.color);
  } else if (effect === "background") {
    const pad = size * (0.04 + 0.32 * strength);
    ctx.fillStyle = ctx.strokeStyle = second;
    if (!el.curve) {
      ctx.beginPath();
      ctx.roundRect(-inner.width / 2 - pad, -inner.height / 2 - pad / 2, inner.width + pad * 2, inner.height + pad, size * 0.2);
      ctx.fill();
    } else {
      // A ribbon that follows the curve, one per line.
      ctx.lineWidth = size * 1.05 + pad;
      for (const line of new Set(glyphs.map((g) => g.line))) {
        ctx.beginPath();
        glyphs.filter((g) => g.line === line).forEach((g, i) => (i ? ctx.lineTo(g.x, g.y) : ctx.moveTo(g.x, g.y)));
        ctx.stroke();
      }
    }
    letters("fill", el.color);
  } else if (effect === "splice") {
    const away = size * (0.03 + 0.1 * strength);
    rim(el.color, size * (0.01 + 0.05 * strength));
    ctx.globalCompositeOperation = "destination-over";
    letters("fill", second, away, away);
    ctx.globalCompositeOperation = "source-over";
  } else if (effect === "hollow") {
    rim(el.color, size * (0.008 + 0.05 * strength));
  } else if (effect === "neon") {
    glow(second, size * (0.12 + 0.35 * strength));
    for (let i = 0; i < 3; i++) letters("fill", second);
    glow(second, size * 0.06);
    letters("fill", paleOf(el.color));
    noGlow();
  } else if (effect === "glitch") {
    const away = size * (0.015 + 0.07 * strength);
    letters("fill", GLITCH_COLORS[0], -away, -away / 3);
    letters("fill", GLITCH_COLORS[1], away, away / 3);
    letters("fill", el.color);
  } else {
    letters("fill", el.color);
  }
  return { canvas, width: canvas.width / px, height: canvas.height / px };
}
