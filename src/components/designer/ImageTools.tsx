"use client";

import { Eraser, Loader2, Pipette, Plus } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { INK_COLORS } from "./art";
import { ColorPicker } from "./ColorPicker";
import type { ImageEl } from "./design-state";
import { inspect, NO_EDIT, render, type Background, type BorderStyle, type Geometry, type ImageEdit } from "./image-edit";

type Made = Geometry & { original: string; name: string; edit: ImageEdit };

/** Remembers what each changed picture was made from, so changes are always made to the original and can be undone. */
const made = new Map<string, Made>();

/** The picture a changed one started as. */
export const originalOf = (src: string) => made.get(src)?.original ?? src;

const BORDERS: { value: BorderStyle | null; label: string }[] = [
  { value: null, label: "None" },
  { value: "outline", label: "Outline" },
  { value: "circle", label: "Circle" },
  { value: "box", label: "Box" },
];

function ColorGrid({ label, value, onPick, first }: { label: string; value?: string; onPick: (hex: string) => void; first?: ReactNode }) {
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

/** Background removal, color swapping and borders for the selected picture. */
export function ImageTools({
  el,
  onChange,
  snapshot,
}: {
  el: ImageEl;
  onChange: (update: (el: ImageEl) => ImageEl) => void;
  /** A picture of the decorated product, for picking a color where the browser has no eyedropper. */
  snapshot: () => Promise<HTMLCanvasElement | null>;
}) {
  const record = made.get(el.src);
  const original = record?.original ?? el.src;
  const edit = record?.edit ?? NO_EDIT;
  const look = `${original.length}:${original.slice(-64)}:${edit.removeBg}:${edit.inside}`;
  const [info, setInfo] = useState<{ look: string; background: Background; inks: string[]; width: number; height: number } | null>(null);
  const [picking, setPicking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [custom, setCustom] = useState(false);
  const [sample, setSample] = useState("");
  const sampled = useRef<HTMLCanvasElement | null>(null);
  const known = info?.look === look ? info : null;

  useEffect(() => {
    let stale = false;
    inspect(original, edit)
      .then((result) => {
        if (!stale) setInfo({ look, ...result });
      })
      .catch(() => {
        if (!stale) setInfo({ look, background: "busy", inks: [], width: 1, height: 1 });
      });
    return () => {
      stale = true;
    };
    // `look` covers everything inspect depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [look]);

  if (!known) return <p className="text-xs text-muted-foreground">Reading your art…</p>;

  const current: Made = record ?? {
    original,
    name: el.name,
    edit,
    width: known.width,
    height: known.height,
    cx: known.width / 2,
    cy: known.height / 2,
  };

  /** `stay` leaves the color choices open, for fine-tuning. */
  async function apply(changes: Partial<ImageEdit>, stay = false) {
    if (!stay) {
      setPicking(null);
      setCustom(false);
    }
    setSample("");
    setBusy(true);
    try {
      const nextEdit = { ...current.edit, ...changes };
      const { src, ...shape } = await render(current.original, nextEdit);
      const untouched = src === current.original;
      // Changed pictures need their own name so the job file isn't mistaken for the upload.
      const name = untouched ? current.name : `${current.name.replace(/\.[a-z0-9]+$/i, "")} edited.png`;
      if (!untouched) made.set(src, { ...shape, original: current.original, name: current.name, edit: nextEdit });
      onChange((old) => {
        // The art keeps its size and stays where it is, whatever is added or trimmed around it.
        const unit = old.size / current.width;
        const dx = (current.cx - current.width / 2 - (shape.cx - shape.width / 2)) * unit;
        const dy = (current.cy - current.height / 2 - (shape.cy - shape.height / 2)) * unit;
        const turn = (old.rotation * Math.PI) / 180;
        return {
          ...old,
          src,
          name,
          size: shape.width * unit,
          aspect: shape.width / shape.height,
          x: old.x + dx * Math.cos(turn) - dy * Math.sin(turn),
          y: old.y + dx * Math.sin(turn) + dy * Math.cos(turn),
        };
      });
    } catch (error) {
      console.error("Couldn't change the picture", error);
      toast.error("We couldn't make that change. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const swapped = Object.keys(edit.swaps).length > 0;
  const chosen = picking && known.inks.includes(picking) ? picking : null;
  const swap = (ink: string, hex: string) => void apply({ swaps: { ...edit.swaps, [ink]: hex.toLowerCase() } }, true);

  /** Takes a color from anywhere on screen, or, on phones and other browsers without that, from a picture of the product. */
  async function dropper(ink: string) {
    setPicking(ink);
    const EyeDropper = (window as unknown as { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper;
    if (EyeDropper) {
      const picked = await new EyeDropper().open().catch(() => null);
      if (picked) swap(ink, picked.sRGBHex);
      return;
    }
    const canvas = await snapshot().catch(() => null);
    if (!canvas) {
      toast.error("We couldn't open the color picker. Try the color box instead.");
      return;
    }
    sampled.current = canvas;
    setSample(canvas.toDataURL("image/jpeg", 0.92));
  }

  function takeColor(e: MouseEvent<HTMLImageElement>) {
    const canvas = sampled.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !chosen) return;
    const box = e.currentTarget.getBoundingClientRect();
    const x = Math.floor(((e.clientX - box.left) / box.width) * canvas.width);
    const y = Math.floor(((e.clientY - box.top) / box.height) * canvas.height);
    const [r, g, b, a] = ctx.getImageData(x, y, 1, 1).data;
    if (a) swap(chosen, `#${[r, g, b].map((n) => n!.toString(16).padStart(2, "0")).join("")}`);
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label className="flex items-center gap-1.5">
          Background
          {busy && <Loader2 className="h-3 w-3 animate-spin" />}
        </Label>
        {edit.removeBg ? (
          <>
            <label className="flex items-start gap-2 text-xs">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={edit.inside}
                disabled={busy}
                onChange={(e) => void apply({ inside: e.target.checked, swaps: {} })}
              />
              Also clear it inside letters and shapes
            </label>
            <Button variant="outline" className="w-full" disabled={busy} onClick={() => void apply({ removeBg: false, inside: false, swaps: {} })}>
              Put background back
            </Button>
          </>
        ) : known.background === "plain" ? (
          <Button variant="outline" className="w-full" disabled={busy} onClick={() => void apply({ removeBg: true, swaps: {} })}>
            <Eraser className="h-4 w-4" />
            Remove background
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground">
            {known.background === "clear"
              ? "Your art already has a see-through background."
              : "Background removal works on a plain, single-color background."}
          </p>
        )}
      </div>

      <div className="space-y-2">
        <Label>Logo colors</Label>
        {known.inks.length ? (
          <>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Logo colors">
              {known.inks.map((ink, i) => (
                <button
                  key={ink}
                  type="button"
                  disabled={busy}
                  aria-label={`Change color ${i + 1}`}
                  aria-pressed={chosen === ink}
                  onClick={() => {
                    setPicking(chosen === ink ? null : ink);
                    setSample("");
                  }}
                  className={cn("h-8 w-8 rounded-full border shadow-xs", chosen === ink && "ring-2 ring-primary ring-offset-2 ring-offset-card")}
                  style={{ backgroundColor: edit.swaps[ink] ?? ink, borderColor: "#c3cad6" }}
                />
              ))}
            </div>
            {chosen ? (
              <div className="space-y-2 rounded-lg border border-primary p-2">
                <p className="text-xs font-medium">Change the circled color to:</p>
                {sample && (
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">Tap the picture to pick a color.</p>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={sample} alt="Your product, to pick a color from" onClick={takeColor} className="w-full cursor-crosshair rounded-md bg-muted" />
                  </div>
                )}
                {custom && (
                  <ColorPicker
                    key={chosen}
                    value={edit.swaps[chosen] ?? chosen}
                    disabled={busy}
                    onPick={(hex) => swap(chosen, hex)}
                    onDropper={() => void dropper(chosen)}
                  />
                )}
                <ColorGrid
                  label="New color"
                  onPick={(hex) => void apply({ swaps: { ...edit.swaps, [chosen]: hex } })}
                  first={
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        aria-label="Any color"
                        title="Any color"
                        aria-pressed={custom}
                        onClick={() => {
                          setSample("");
                          setCustom(!custom);
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-full p-[3px]"
                        style={{ background: "conic-gradient(#f33, #fc3, #3c3, #3cc, #36f, #c3f, #f33)" }}
                      >
                        <span className="flex h-full w-full items-center justify-center rounded-full bg-card">
                          <Plus className="h-3.5 w-3.5" />
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        aria-label="Eyedropper"
                        title="Pick a color"
                        onClick={() => void dropper(chosen)}
                        className="flex h-7 w-7 items-center justify-center rounded-full border shadow-xs"
                        style={{ borderColor: "#c3cad6" }}
                      >
                        <Pipette className="h-3.5 w-3.5" />
                      </button>
                    </>
                  }
                />
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Tap a color to swap it. Words and shapes stay exactly as they are.</p>
            )}
            {swapped && (
              <Button variant="outline" className="w-full" disabled={busy} onClick={() => void apply({ swaps: {} })}>
                Original colors
              </Button>
            )}
          </>
        ) : (
          <p className="text-xs text-muted-foreground">Color swapping works on logos with solid colors, not photos or shading.</p>
        )}
      </div>

      <div className="space-y-2">
        <Label>Border</Label>
        <div className="grid grid-cols-4 gap-1" role="group" aria-label="Border">
          {BORDERS.map((b) => {
            const active = (edit.border?.style ?? null) === b.value;
            return (
              <Button
                key={b.label}
                variant={active ? "default" : "outline"}
                size="sm"
                className="px-1"
                aria-pressed={active}
                disabled={busy}
                onClick={() => void apply({ border: b.value && { style: b.value, color: edit.border?.color ?? "#000000" } })}
              >
                {b.label}
              </Button>
            );
          })}
        </div>
        {edit.border && (
          <>
            <ColorGrid
              label="Border color"
              value={edit.border.color}
              onPick={(color) => void apply({ border: { style: edit.border!.style, color } })}
            />
            {!edit.removeBg && known.background === "plain" && (
              <p className="text-xs text-muted-foreground">Remove the background first and the border will follow your art.</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
