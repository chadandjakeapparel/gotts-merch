"use client";

import { Minus, Plus } from "lucide-react";
import { useState } from "react";

import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import { AnyColor } from "./AnyColor";
import { INK_COLORS } from "./art";
import { effectColorOf, glitchColorsOf, type TextEffect, type TextEl } from "./design-types";
import { TextArt } from "./TextArt";

const EFFECTS: { value: TextEffect; label: string; amount?: string; color?: boolean }[] = [
  { value: "none", label: "None" },
  { value: "drop", label: "Drop", amount: "Distance", color: true },
  { value: "glow", label: "Glow", amount: "Spread", color: true },
  { value: "echo", label: "Echo", amount: "Distance", color: true },
  { value: "outline", label: "Outline", amount: "Thickness", color: true },
  { value: "background", label: "Background", amount: "Padding", color: true },
  { value: "splice", label: "Splice", amount: "Thickness", color: true },
  { value: "hollow", label: "Hollow", amount: "Thickness" },
  { value: "neon", label: "Neon", amount: "Spread", color: true },
  { value: "glitch", label: "Glitch", amount: "Distance" },
];

const sample: TextEl = { id: "sample", type: "text", text: "Ag", font: "Inter", color: "#1d4e89", bold: true, italic: false, x: 0, y: 0, rotation: 0, size: 100 };

function Tile({ label, active, el, onClick }: { label: string; active: boolean; el: TextEl; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={active} aria-label={label} onClick={onClick} className="flex min-w-0 flex-col items-center gap-1">
      <span className={cn("flex h-16 w-full items-center justify-center overflow-hidden rounded-lg border bg-white p-1", active ? "border-primary ring-2 ring-primary" : "border-border")}>
        <TextArt el={el} fit />
      </span>
      <span className="max-w-full truncate text-xs">{label}</span>
    </button>
  );
}

/** A slider with its number and one-step buttons. */
function Level({ label, value, onChange }: { label: string; value: number; onChange: (value: number, step?: boolean) => void }) {
  const set = (next: number, step?: boolean) => onChange(Math.min(100, Math.max(0, next)), step);
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium">{label}</p>
      <div className="flex items-center gap-2">
        <Slider aria-label={label} min={0} max={100} step={1} value={[value]} onValueChange={([v]) => v !== undefined && set(v, false)} />
        <div className="flex shrink-0 items-center gap-1 rounded-lg border border-border px-1">
          <button type="button" aria-label={`Less ${label.toLowerCase()}`} className="p-1" onClick={() => set(value - 5)}>
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="w-7 text-center text-sm tabular-nums">{value}</span>
          <button type="button" aria-label={`More ${label.toLowerCase()}`} className="p-1" onClick={() => set(value + 5)}>
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

/** A color circle that opens the ink colors. `keep` leaves them open, for fine-tuning. */
function ColorRow({
  label,
  value,
  open,
  onOpen,
  onPick,
  snapshot,
}: {
  label: string;
  value: string;
  open: boolean;
  onOpen: () => void;
  onPick: (hex: string, keep: boolean) => void;
  snapshot: () => Promise<HTMLCanvasElement | null>;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium">{label}</p>
        <button
          type="button"
          aria-label={label}
          aria-expanded={open}
          onClick={onOpen}
          className="h-8 w-8 rounded-full border shadow-xs"
          style={{ backgroundColor: value, borderColor: "#c3cad6" }}
        />
      </div>
      {open && (
        <AnyColor value={value} onPick={(hex) => onPick(hex, true)} snapshot={snapshot}>
          {(first) => (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={`${label} choices`}>
              {first}
              {INK_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  aria-label={c.name}
                  title={c.name}
                  onClick={() => onPick(c.hex, false)}
                  className={cn("h-7 w-7 rounded-full border shadow-xs", value === c.hex && "ring-2 ring-primary ring-offset-2 ring-offset-card")}
                  style={{ backgroundColor: c.hex, borderColor: "#c3cad6" }}
                />
              ))}
            </div>
          )}
        </AnyColor>
      )}
    </div>
  );
}

/** Bending the text, and the effects that can be put on it. `step` is false while a slider is being dragged. */
export function TextEffects({
  el,
  onChange,
  snapshot,
}: {
  el: TextEl;
  onChange: (patch: Partial<TextEl>, step?: boolean) => void;
  snapshot: () => Promise<HTMLCanvasElement | null>;
}) {
  const [picking, setPicking] = useState<1 | 2 | null>(null);
  // Zero is still "curve mode", so dragging through the middle keeps the slider.
  const curving = el.curve !== undefined;
  const curve = el.curve ?? 0;
  const effect = EFFECTS.find((e) => e.value === (el.effect ?? "none"))!;
  const amount = el.amount ?? 50;
  const row = (which: 1 | 2, label: string, value: string) => (
    <ColorRow
      label={label}
      value={value}
      open={picking === which}
      onOpen={() => setPicking(picking === which ? null : which)}
      snapshot={snapshot}
      onPick={(hex, keep) => {
        if (!keep) setPicking(null);
        onChange(which === 1 ? { effectColor: hex } : { effectColor2: hex });
      }}
    />
  );
  const bend = Math.abs(curve) || 35;

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label>Shape</Label>
        <div className="grid grid-cols-3 gap-2">
          <Tile label="Straight" active={!curving} el={{ ...sample, text: "ABCD" }} onClick={() => onChange({ curve: undefined })} />
          <Tile label="Curve" active={curving && curve >= 0} el={{ ...sample, text: "ABCD", curve: 35 }} onClick={() => onChange({ curve: bend })} />
          <Tile label="Upside down" active={curve < 0} el={{ ...sample, text: "ABCD", curve: -35 }} onClick={() => onChange({ curve: -bend })} />
        </div>
        {curving && (
          <div className="space-y-1">
            <p className="text-xs font-medium">Curve amount · {Math.abs(curve)}</p>
            <Slider
              aria-label="Curve amount"
              min={5}
              max={100}
              step={1}
              value={[Math.abs(curve)]}
              onValueChange={([v]) => v !== undefined && onChange({ curve: curve < 0 ? -v : v }, false)}
            />
          </div>
        )}
        <Level label="Letter spacing" value={el.spacing ?? 0} onChange={(spacing, step) => onChange({ spacing }, step)} />
      </div>

      <div className="space-y-2">
        <Label>Effects</Label>
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="Effects">
          {EFFECTS.map((e) => (
            <Tile
              key={e.value}
              label={e.label}
              active={effect.value === e.value}
              el={{ ...sample, effect: e.value }}
              onClick={() => {
                setPicking(null);
                // Each effect starts with its own colors and strength.
                onChange({ effect: e.value, effectColor: undefined, effectColor2: undefined, amount: 50 });
              }}
            />
          ))}
        </div>

        {effect.amount && <Level label={effect.amount} value={amount} onChange={(next, step) => onChange({ amount: next }, step)} />}

        {effect.color && row(1, "Effect color", effectColorOf(el))}
        {effect.value === "glitch" && (
          <>
            {row(1, "Left glitch color", glitchColorsOf(el)[0])}
            {row(2, "Right glitch color", glitchColorsOf(el)[1])}
            <p className="text-xs text-muted-foreground">The letters themselves use the text color above.</p>
          </>
        )}
      </div>
    </div>
  );
}
