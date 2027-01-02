"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { INK_COLORS } from "./art";
import { flatColors, recolor } from "./recolor";

type Origin = { src: string; inks: string[]; swaps: Record<string, string> };

/** Remembers what each recolored picture was made from, so changes are always made to the original and can be undone. */
const origins = new Map<string, Origin>();

/** The colors in a logo, each of which can be swapped for another. */
export function LogoColors({ src, onChange }: { src: string; onChange: (src: string) => void }) {
  const [found, setFound] = useState<{ src: string; inks: string[] } | null>(null);
  const [picking, setPicking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const origin = origins.get(src);
  const inks = origin?.inks ?? (found?.src === src ? found.inks : null);

  useEffect(() => {
    if (origins.has(src)) return;
    let stale = false;
    flatColors(src)
      .catch(() => [])
      .then((result) => {
        if (!stale) setFound({ src, inks: result });
      });
    return () => {
      stale = true;
    };
  }, [src]);

  if (!inks) return <p className="text-xs text-muted-foreground">Reading the colors…</p>;
  if (!inks.length) return <p className="text-xs text-muted-foreground">Color swapping works on logos with solid colors, not photos or shading.</p>;

  const base = origin ?? { src, inks, swaps: {} };

  async function swap(ink: string, to: string) {
    setPicking(null);
    setBusy(true);
    try {
      const swaps = { ...base.swaps, [ink]: to };
      const next = await recolor(base.src, base.inks, swaps);
      origins.set(next, { ...base, swaps });
      onChange(next);
    } catch {
      toast.error("We couldn't change that color. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <Label className="flex items-center gap-1.5">
        Logo colors
        {busy && <Loader2 className="h-3 w-3 animate-spin" />}
      </Label>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Logo colors">
        {base.inks.map((ink, i) => (
          <button
            key={ink}
            type="button"
            disabled={busy}
            aria-label={`Change color ${i + 1}`}
            aria-pressed={picking === ink}
            onClick={() => setPicking(picking === ink ? null : ink)}
            className={cn("h-8 w-8 rounded-full border shadow-xs", picking === ink && "ring-2 ring-primary ring-offset-2 ring-offset-card")}
            style={{ backgroundColor: base.swaps[ink] ?? ink, borderColor: "#c3cad6" }}
          />
        ))}
      </div>
      {picking ? (
        <div className="space-y-1.5 rounded-lg border border-primary p-2">
          <p className="text-xs font-medium">Change it to:</p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="New color">
            {INK_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                aria-label={c.name}
                title={c.name}
                onClick={() => void swap(picking, c.hex)}
                className="h-7 w-7 rounded-full border shadow-xs"
                style={{ backgroundColor: c.hex, borderColor: "#c3cad6" }}
              />
            ))}
          </div>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Tap a color to swap it. Words and shapes stay exactly as they are.</p>
      )}
      {origin && (
        <Button variant="outline" className="w-full" disabled={busy} onClick={() => onChange(origin.src)}>
          Original colors
        </Button>
      )}
    </div>
  );
}
