"use client";

import { Minus, Plus } from "lucide-react";
import { useState } from "react";

import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import { INK_COLORS } from "./art";
import { effectColorOf, type TextEffect, type TextEl } from "./design-types";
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

/** Bending the text, and the effects that can be put on it. `step` is false while a slider is being dragged. */
export function TextEffects({ el, onChange }: { el: TextEl; onChange: (patch: Partial<TextEl>, step?: boolean) => void }) {
  const [picking, setPicking] = useState(false);
  // Zero is still "curve mode", so dragging through the middle keeps the slider.
  const curving = el.curve !== undefined;
  const curve = el.curve ?? 0;
  const effect = EFFECTS.find((e) => e.value === (el.effect ?? "none"))!;
  const amount = el.amount ?? 50;
  const color = effectColorOf(el);
  const setAmount = (next: number, step?: boolean) => onChange({ amount: Math.min(100, Math.max(0, next)) }, step);

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label>Shape</Label>
        <div className="grid grid-cols-3 gap-2">
          <Tile label="Straight" active={!curving} el={{ ...sample, text: "ABCD" }} onClick={() => onChange({ curve: undefined })} />
          <Tile label="Curve" active={curving} el={{ ...sample, text: "ABCD", curve: 35 }} onClick={() => onChange({ curve: curve || 35 })} />
        </div>
        {curving && (
          <>
            <p className="text-xs text-muted-foreground">Curve · {curve}. Drag left of center to curve it the other way.</p>
            <Slider aria-label="Curve" min={-100} max={100} step={1} value={[curve]} onValueChange={([v]) => v !== undefined && onChange({ curve: v }, false)} />
          </>
        )}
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
                setPicking(false);
                // Each effect starts with its own color and strength.
                onChange({ effect: e.value, effectColor: undefined, amount: 50 });
              }}
            />
          ))}
        </div>

        {effect.amount && (
          <div className="space-y-1">
            <p className="text-xs font-medium">{effect.amount}</p>
            <div className="flex items-center gap-2">
              <Slider aria-label={effect.amount} min={0} max={100} step={1} value={[amount]} onValueChange={([v]) => v !== undefined && setAmount(v, false)} />
              <div className="flex shrink-0 items-center gap-1 rounded-lg border border-border px-1">
                <button type="button" aria-label="Less" className="p-1" onClick={() => setAmount(amount - 5)}>
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="w-7 text-center text-sm tabular-nums">{amount}</span>
                <button type="button" aria-label="More" className="p-1" onClick={() => setAmount(amount + 5)}>
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {effect.color && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium">Effect color</p>
              <button
                type="button"
                aria-label="Effect color"
                aria-expanded={picking}
                onClick={() => setPicking(!picking)}
                className="h-8 w-8 rounded-full border shadow-xs"
                style={{ backgroundColor: color, borderColor: "#c3cad6" }}
              />
            </div>
            {picking && (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Effect colors">
                {INK_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    aria-label={c.name}
                    title={c.name}
                    onClick={() => {
                      setPicking(false);
                      onChange({ effectColor: c.hex });
                    }}
                    className={cn("h-7 w-7 rounded-full border shadow-xs", color === c.hex && "ring-2 ring-primary ring-offset-2 ring-offset-card")}
                    style={{ backgroundColor: c.hex, borderColor: "#c3cad6" }}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
