"use client";

import { Pipette } from "lucide-react";
import { useState, type KeyboardEvent, type PointerEvent } from "react";

type Hsv = { h: number; s: number; v: number };

function toHsv(hex: string): Hsv {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const v = Math.max(r, g, b);
  const d = v - Math.min(r, g, b);
  const h = !d ? 0 : v === r ? ((g - b) / d + 6) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: v ? d / v : 0, v };
}

function toHex({ h, s, v }: Hsv): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(5)}${f(3)}${f(1)}`;
}

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** Follows a finger or mouse across an area, as fractions of its width and height. */
function drag(move: (x: number, y: number) => void, done: () => void) {
  const at = (e: PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    move(clamp((e.clientX - box.left) / box.width), clamp((e.clientY - box.top) / box.height));
  };
  return {
    onPointerDown: (e: PointerEvent) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      at(e);
    },
    onPointerMove: (e: PointerEvent) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) at(e);
    },
    onPointerUp: done,
  };
}

const knob = "pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] shadow-md";

/** Any color at all: a shade square, a hue bar, a color code box and an eyedropper. Reports when the choice is let go. */
export function ColorPicker({
  value,
  disabled,
  onPick,
  onDropper,
}: {
  value: string;
  disabled: boolean;
  onPick: (hex: string) => void;
  onDropper: () => void;
}) {
  const [hsv, setHsv] = useState(() => toHsv(value));
  const [typed, setTyped] = useState<string | null>(null);
  const [seen, setSeen] = useState(value);
  // The color changed from outside (a swatch, the dropper, undo).
  if (seen !== value) {
    setSeen(value);
    if (toHex(hsv) !== value) setHsv(toHsv(value));
  }
  const hex = toHex(hsv);

  const commit = (next = hex) => {
    if (!disabled && next !== value) onPick(next);
  };
  const commitTyped = () => {
    if (typed === null) return;
    const code = typed.trim().replace(/^#?/, "#").toLowerCase();
    setTyped(null);
    if (!/^#[0-9a-f]{6}$/.test(code)) return;
    setHsv(toHsv(code));
    commit(code);
  };
  const arrows = (change: (dx: number, dy: number) => Hsv) => (e: KeyboardEvent) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = change(step[0]!, step[1]!);
    setHsv(next);
    commit(toHex(next));
  };

  return (
    <div className="space-y-3">
      <div
        role="slider"
        tabIndex={0}
        aria-label="Shade"
        aria-valuetext={hex}
        aria-valuenow={Math.round(hsv.v * 100)}
        className="relative h-36 w-full cursor-crosshair touch-none rounded-lg"
        style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))` }}
        onKeyDown={arrows((dx, dy) => ({ ...hsv, s: clamp(hsv.s + dx * 0.05), v: clamp(hsv.v + dy * 0.05) }))}
        {...drag(
          (x, y) => setHsv((c) => ({ ...c, s: x, v: 1 - y })),
          () => commit(),
        )}
      >
        <span className={knob} style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, borderColor: "#fff", backgroundColor: hex }} />
      </div>
      <div
        role="slider"
        tabIndex={0}
        aria-label="Hue"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(hsv.h)}
        className="relative h-4 w-full cursor-pointer touch-none rounded-full"
        style={{ background: "linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)" }}
        onKeyDown={arrows((dx, dy) => ({ ...hsv, h: Math.min(359, Math.max(0, hsv.h + (dx + dy) * 6)) }))}
        {...drag(
          // A gray has no hue to show, so moving the bar gives it one.
          (x) => setHsv((c) => ({ h: Math.min(359.9, x * 360), s: c.s || 0.8, v: c.v || 0.8 })),
          () => commit(),
        )}
      >
        <span className={knob} style={{ left: `${(hsv.h / 360) * 100}%`, top: "50%", borderColor: "#fff", backgroundColor: `hsl(${hsv.h} 100% 50%)` }} />
      </div>
      <div className="flex gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-border px-2">
          <span className="h-5 w-5 shrink-0 rounded-full border" style={{ backgroundColor: hex, borderColor: "#c3cad6" }} />
          <input
            aria-label="Color code"
            className="w-full min-w-0 border-0 bg-transparent py-1.5 text-base uppercase outline-none"
            value={typed ?? hex.toUpperCase()}
            maxLength={7}
            spellCheck={false}
            disabled={disabled}
            onChange={(e) => setTyped(e.target.value)}
            onBlur={commitTyped}
            onKeyDown={(e) => e.key === "Enter" && commitTyped()}
          />
        </div>
        <button
          type="button"
          aria-label="Pick a color from the screen"
          disabled={disabled}
          onClick={onDropper}
          className="flex w-11 shrink-0 items-center justify-center rounded-lg border border-border"
        >
          <Pipette className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
