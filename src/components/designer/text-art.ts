/**
 * Draws curved text and text effects onto a canvas. The design screen, the
 * cart, proofs and decoration previews all use this, so they look the same.
 */
import { effectColorOf, glitchColorsOf, paleOf, type TextEl } from "./design-types";

export const fontOf = (el: TextEl) => `${el.italic ? "italic " : ""}${el.bold ? 700 : 400} ${el.size}px "${el.font}", sans-serif`;

/** Plain straight text is drawn as ordinary text; anything else needs this. */
export const isFancy = (el: TextEl) => Boolean(el.curve) || Boolean(el.spacing) || (el.effect ?? "none") !== "none";

/** A line of ordinary text, or one letter of a curved or spaced-out one. */
interface Glyph {
  text: string;
  line: number;
  x: number;
  y: number;
  turn: number;
  /** Where to draw relative to (x, y), so the ink itself is what's centred there. */
  ox: number;
  oy: number;
  /** Extent of the ink around (x, y). */
  width: number;
  top: number;
  bottom: number;
}

/** Room each effect needs around the letters, as a share of the text size. */
const ROOM = { none: 0.08, drop: 0.35, glow: 0.65, echo: 0.4, outline: 0.15, background: 0.55, splice: 0.3, hollow: 0.12, neon: 0.65, glitch: 0.14 };

function layout(ctx: CanvasRenderingContext2D, el: TextEl) {
  ctx.font = fontOf(el);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lines = el.text.split("\n");
  const bend = ((el.curve ?? 0) / 100) * Math.PI * 1.8;
  const gap = (el.size * (el.spacing ?? 0)) / 100;
  const glyphs: Glyph[] = [];
  lines.forEach((text, line) => {
    const y = (line - (lines.length - 1) / 2) * el.size * 1.1;
    // The letters as drawn, not the font's line box, which sits off-centre in most fonts.
    const ink = ctx.measureText(text);
    const total = ink.width;
    const top = ink.actualBoundingBoxAscent;
    const bottom = ink.actualBoundingBoxDescent;
    if ((!bend && !gap) || !total) {
      const left = ink.actualBoundingBoxLeft;
      const right = ink.actualBoundingBoxRight;
      glyphs.push({ text, line, x: 0, y, turn: 0, ox: (left - right) / 2, oy: 0, width: left + right, top, bottom });
      return;
    }
    const letters = Array.from(text);
    const spread = total + gap * (letters.length - 1);
    const radius = bend ? spread / bend : 0;
    // On a curve every letter shares a baseline, set so the line's ink is centred on it.
    const oy = bend ? (top - bottom) / 2 : 0;
    const half = (top + bottom) / 2;
    letters.forEach((letter, i) => {
      const width = ctx.measureText(letter).width;
      const along = ctx.measureText(letters.slice(0, i).join("")).width + gap * i + width / 2 - spread / 2;
      const turn = bend ? along / radius : 0;
      glyphs.push({
        text: letter,
        line,
        x: bend ? radius * Math.sin(turn) : along,
        y: bend ? y + radius * (1 - Math.cos(turn)) : y,
        turn,
        ox: 0,
        oy,
        width,
        top: bend ? half : top,
        bottom: bend ? half : bottom,
      });
    });
  });

  let [x0, y0, x1, y1] = [0, 0, 0, 0];
  glyphs.forEach((g, i) => {
    const cos = Math.cos(g.turn);
    const sin = Math.sin(g.turn);
    for (const [cx, cy] of [
      [-g.width / 2, -g.top],
      [g.width / 2, -g.top],
      [-g.width / 2, g.bottom],
      [g.width / 2, g.bottom],
    ] as const) {
      const x = g.x + cx * cos - cy * sin;
      const y = g.y + cx * sin + cy * cos;
      const start = !i && cx < 0 && cy < 0;
      x0 = start ? x : Math.min(x0, x);
      x1 = start ? x : Math.max(x1, x);
      y0 = start ? y : Math.min(y0, y);
      y1 = start ? y : Math.max(y1, y);
    }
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
  // Resizing the canvas reset these, so they're set again.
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
      if (mode === "fill") ctx.fillText(g.text, g.ox, g.oy);
      else ctx.strokeText(g.text, g.ox, g.oy);
      ctx.restore();
    }
  };
  // Blur isn't affected by the canvas scale, so it is given in pixels.
  const glow = (color: string, reach: number) => {
    ctx.shadowColor = color;
    ctx.shadowBlur = reach * px;
  };
  const noGlow = () => glow("transparent", 0);
  /** Where the letters actually put ink; font measurements miss things like a slanted italic. */
  const inkBox = () => {
    const probe = document.createElement("canvas");
    probe.width = canvas.width;
    probe.height = canvas.height;
    const p = probe.getContext("2d", { willReadFrequently: true })!;
    p.setTransform(ctx.getTransform());
    p.font = fontOf(el);
    p.textAlign = "center";
    p.textBaseline = "middle";
    for (const g of glyphs) p.fillText(g.text, g.x + g.ox, g.y + g.oy);
    const { data } = p.getImageData(0, 0, probe.width, probe.height);
    let [x0, y0, x1, y1] = [probe.width, probe.height, 0, 0];
    for (let y = 0; y < probe.height; y++) {
      for (let x = 0; x < probe.width; x++) {
        if (data[(y * probe.width + x) * 4 + 3]! < 128) continue;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x + 1);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y + 1);
      }
    }
    // Nothing visible (only spaces): fall back to the measured box.
    if (x1 <= x0) return { x: -inner.width / 2, y: -inner.height / 2, width: inner.width, height: inner.height };
    return { x: (x0 - probe.width / 2) / px, y: (y0 - probe.height / 2) / px, width: (x1 - x0) / px, height: (y1 - y0) / px };
  };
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
      // The same space on both sides, and the same above and below.
      const ink = inkBox();
      const side = pad + size * 0.1;
      const above = pad + size * 0.04;
      ctx.roundRect(ink.x - side, ink.y - above, ink.width + side * 2, ink.height + above * 2, size * 0.2);
      ctx.fill();
    } else {
      // A ribbon that follows the curve, one per line.
      for (const line of new Set(glyphs.map((g) => g.line))) {
        const tall = glyphs.find((g) => g.line === line)!;
        ctx.lineWidth = tall.top + tall.bottom + pad * 2 + size * 0.08;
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
    const [left, right] = glitchColorsOf(el);
    letters("fill", left, -away, -away / 3);
    letters("fill", right, away, away / 3);
    letters("fill", el.color);
  } else {
    letters("fill", el.color);
  }
  return { canvas, width: canvas.width / px, height: canvas.height / px };
}
