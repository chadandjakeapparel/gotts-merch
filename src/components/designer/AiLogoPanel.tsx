"use client";

import { Loader2, Sparkles } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type LogoSet = { id: number; prompt: string; options: { id: number; url: string; name: string }[] };

/** Describe a logo, get four options; every set stays listed underneath. */
export function AiLogoPanel({ onUse }: { onUse: (url: string, name: string) => void }) {
  const [prompt, setPrompt] = useState("");
  const [sets, setSets] = useState<LogoSet[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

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
      <h2 className="mb-2 flex items-center gap-1.5 font-display text-sm font-bold uppercase tracking-wider text-muted-foreground">
        <Sparkles className="h-4 w-4 text-primary" />
        Create with AI
      </h2>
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
      </form>
      {busy && <p className="mt-2 text-xs text-muted-foreground">This can take a couple of minutes.</p>}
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
    </section>
  );
}
