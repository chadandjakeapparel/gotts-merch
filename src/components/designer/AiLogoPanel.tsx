"use client";

import { Loader2, Sparkles } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionToggle } from "./SectionToggle";

type LogoSet = { id: number; prompt: string; options: { id: number; url: string; name: string }[] };

/** Describe a logo, get four options; every set stays listed underneath. */
export function AiLogoPanel({ onUse }: { onUse: (url: string, name: string) => void }) {
  const [prompt, setPrompt] = useState("");
  const [sets, setSets] = useState<LogoSet[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(true);

  useEffect(() => {
    fetch("/api/ai-logos")
      .then((r) => r.json())
      .then((data: { sets?: LogoSet[] }) =>
        // A set created while this was loading is already on screen.
        setSets((current) => [...current, ...(data.sets ?? []).filter((s) => !current.some((c) => c.id === s.id))]),
      )
      .catch(() => {});
  }, []);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (busy || prompt.trim().length < 3) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/ai-logos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
      });
      const data = (await response.json()) as { ok: boolean; set?: LogoSet; error?: string };
      if (!data.ok || !data.set) {
        setError(data.error || "Couldn't create logos. Try again.");
        return;
      }
      const created = data.set;
      setSets((current) => [created, ...current.filter((s) => s.id !== created.id)]);
    } catch {
      // The drawing carries on server-side, so a dropped connection doesn't lose it.
      setError("The connection dropped. Refresh in a minute to see your logos.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mb-4 rounded-xl border border-border bg-card p-3 shadow-xs">
      <SectionToggle
        // A drawing in progress keeps going while the section is minimized.
        icon={busy ? <Loader2 className="h-4 w-4 animate-spin text-primary" /> : <Sparkles className="h-4 w-4 text-primary" />}
        title="Create with AI"
        open={open}
        onToggle={() => setOpen(!open)}
      />
      {/* Hidden rather than removed, so the typed idea and a drawing in progress are kept. */}
      <div hidden={!open} className="mt-2">
        <form onSubmit={create} className="space-y-2">
          <Input
            value={prompt}
            maxLength={300}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe the logo you want…"
            aria-label="Describe the logo you want"
          />
          <Button type="submit" className="w-full gap-1.5" disabled={busy || prompt.trim().length < 3}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {busy ? "Drawing 4 options…" : "Create 4 options"}
          </Button>
          <p className="text-xs text-muted-foreground">Tip: put the exact words you want on it in &quot;quotes&quot;.</p>
        </form>
        {busy && <p className="mt-2 text-xs text-muted-foreground">This usually takes under a minute.</p>}
        {error && (
          <p role="alert" className="mt-2 text-xs text-destructive">
            {error}
          </p>
        )}
        {sets.length > 0 && (
          <div className="mt-3 max-h-96 space-y-3 overflow-y-auto">
            <p className="text-xs text-muted-foreground">Tap a logo to put it on your product. Your ideas stay saved here.</p>
            {sets.map((set) => (
              <div key={set.id}>
                <p className="mb-1 truncate text-xs font-medium" title={set.prompt}>
                  {set.prompt}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {set.options.map((option, i) => (
                    <button
                      key={option.id}
                      type="button"
                      aria-label={`Use option ${i + 1} for ${set.prompt}`}
                      onClick={() => onUse(option.url, option.name)}
                      // Mid-grey so white and black artwork both show up.
                      className="aspect-square rounded-lg border border-border bg-[#c9ccd1] p-1.5 transition-colors hover:border-primary"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={option.url} alt="" loading="lazy" className="h-full w-full object-contain" />
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
