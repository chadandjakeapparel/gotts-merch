"use client";

import { Pipette, Plus } from "lucide-react";
import { useRef, useState, type MouseEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { ColorPicker } from "./ColorPicker";

type EyeDropperWindow = { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } };

/**
 * Adds "any color" and an eyedropper to a list of swatches. `children` gets the
 * two buttons to put at the start of its list.
 */
export function AnyColor({
  value,
  disabled = false,
  onPick,
  snapshot,
  buttonClass = "h-7 w-7",
  children,
}: {
  value: string;
  disabled?: boolean;
  onPick: (hex: string) => void;
  /** A picture of the decorated product, for picking a color where the browser has no eyedropper. */
  snapshot: () => Promise<HTMLCanvasElement | null>;
  buttonClass?: string;
  children: (first: ReactNode) => ReactNode;
}) {
  const [custom, setCustom] = useState(false);
  const [sample, setSample] = useState("");
  const sampled = useRef<HTMLCanvasElement | null>(null);
  const pick = (hex: string) => {
    setSample("");
    onPick(hex.toLowerCase());
  };

  /** Takes a color from anywhere on screen, or, on phones and other browsers without that, from a picture of the product. */
  async function dropper() {
    const { EyeDropper } = window as unknown as EyeDropperWindow;
    if (EyeDropper) {
      const picked = await new EyeDropper().open().catch(() => null);
      if (picked) pick(picked.sRGBHex);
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
    if (!canvas || !ctx) return;
    const box = e.currentTarget.getBoundingClientRect();
    const x = Math.floor(((e.clientX - box.left) / box.width) * canvas.width);
    const y = Math.floor(((e.clientY - box.top) / box.height) * canvas.height);
    const [r, g, b, a] = ctx.getImageData(x, y, 1, 1).data;
    if (a) pick(`#${[r, g, b].map((n) => n!.toString(16).padStart(2, "0")).join("")}`);
  }

  const round = cn("flex shrink-0 items-center justify-center rounded-full", buttonClass);

  return (
    <div className="space-y-2">
      {sample && (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">Tap the picture to pick a color.</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={sample} alt="Your product, to pick a color from" onClick={takeColor} className="w-full cursor-crosshair rounded-md bg-muted" />
        </div>
      )}
      {custom && <ColorPicker value={value} disabled={disabled} onPick={pick} onDropper={() => void dropper()} />}
      {children(
        <>
          <button
            type="button"
            disabled={disabled}
            aria-label="Any color"
            title="Any color"
            aria-pressed={custom}
            onClick={() => {
              setSample("");
              setCustom(!custom);
            }}
            className={cn(round, "p-[3px]")}
            style={{ background: "conic-gradient(#f33, #fc3, #3c3, #3cc, #36f, #c3f, #f33)" }}
          >
            <span className="flex h-full w-full items-center justify-center rounded-full bg-card">
              <Plus className="h-3.5 w-3.5" />
            </span>
          </button>
          <button
            type="button"
            disabled={disabled}
            aria-label="Eyedropper"
            title="Pick a color"
            onClick={() => void dropper()}
            className={cn(round, "border shadow-xs")}
            style={{ borderColor: "#c3cad6" }}
          >
            <Pipette className="h-3.5 w-3.5" />
          </button>
        </>,
      )}
    </div>
  );
}
