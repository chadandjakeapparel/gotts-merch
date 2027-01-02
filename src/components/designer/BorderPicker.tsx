"use client";

import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { AnyColor } from "./AnyColor";
import { INK_COLORS } from "./art";
import type { BorderStyle, ImageEdit } from "./image-edit";

const BORDERS: { value: BorderStyle | null; label: string }[] = [
  { value: null, label: "None" },
  { value: "outline", label: "Outline" },
  { value: "circle", label: "Circle" },
  { value: "box", label: "Box" },
];

export function ColorGrid({ label, value, onPick, first }: { label: string; value?: string; onPick: (hex: string) => void; first?: ReactNode }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
      {first}
      {INK_COLORS.map((c) => (
        <button
          key={c.hex}
          type="button"
          aria-label={c.name}
          aria-pressed={value === c.hex}
          title={c.name}
          onClick={() => onPick(c.hex)}
          className={cn("h-7 w-7 rounded-full border shadow-xs", value === c.hex && "ring-2 ring-primary ring-offset-2 ring-offset-card")}
          style={{ backgroundColor: c.hex, borderColor: "#c3cad6" }}
        />
      ))}
    </div>
  );
}

/** None, outline, circle or box, and the color of it. */
export function BorderPicker({
  border,
  disabled = false,
  onChange,
  snapshot,
  note,
}: {
  border: ImageEdit["border"];
  disabled?: boolean;
  onChange: (border: ImageEdit["border"]) => void;
  /** A picture of the decorated product, for picking a color where the browser has no eyedropper. */
  snapshot: () => Promise<HTMLCanvasElement | null>;
  note?: ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label>Border</Label>
      <div className="grid grid-cols-4 gap-1" role="group" aria-label="Border">
        {BORDERS.map((b) => {
          const active = (border?.style ?? null) === b.value;
          return (
            <Button
              key={b.label}
              variant={active ? "default" : "outline"}
              size="sm"
              className="px-1"
              aria-pressed={active}
              disabled={disabled}
              onClick={() => onChange(b.value && { style: b.value, color: border?.color ?? "#000000" })}
            >
              {b.label}
            </Button>
          );
        })}
      </div>
      {border && (
        <>
          <AnyColor value={border.color} disabled={disabled} snapshot={snapshot} onPick={(color) => onChange({ style: border.style, color })}>
            {(first) => <ColorGrid label="Border color" value={border.color} first={first} onPick={(color) => onChange({ style: border.style, color })} />}
          </AnyColor>
          {note}
        </>
      )}
    </div>
  );
}
