"use client";

import { Loader2, Pencil, Sparkles } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionToggle } from "./SectionToggle";

type LogoOption = { id: number; url: string; name: string };
/** `replaces` lists the pictures a changed version should take the place of on the product. */
type LogoSet = { id: number; prompt: string; options: LogoOption[]; replaces?: string[] };

/** Describe a logo, get four options; every set stays listed underneath. */
export function AiLogoPanel({ onUse }: { onUse: (url: string, name: string, replaces?: string[]) => void }) {
  const [prompt, setPrompt] = useState("");
  const [sets, setSets] = useState<LogoSet[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(true);
  const [editing, setEditing] = useState<LogoOption | null>(null);
  const [change, setChange] = useState("");
  const editor = useRef<HTMLFormElement>(null);
  const results = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (editing) editor.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [editing]);

  useEffect(() => {
    fetch("/api/ai-logos")
      .then((r) => r.json())
      .then((data: { sets?: LogoSet[] }) =>
        // A set created while this was loading is already on screen.
        setSets((current) => [...current, ...(data.sets ?? []).filter((s) => !current.some((c) => c.id === s.id))]),
      )
      .catch(() => {});
  }, []);

  /** Asks for new logos, or, with `source`, for changed versions of that one. */
  async function request(text: string, source?: LogoOption) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/ai-logos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: text, editId: source?.id }),
      });
      const data = (await response.json()) as { ok: boolean; set?: LogoSet; error?: string };
      if (!data.ok || !data.set) {
        setError(data.error || "Couldn't create logos. Try again.");
        return;
      }
      const created: LogoSet = source
        ? { ...data.set, replaces: [source.url, ...data.set.options.map((o) => o.url)] }
        : data.set;
      setSets((current) => [created, ...current.filter((s) => s.id !== created.id)]);
      if (source) {
        setEditing(null);
        setChange("");
      }
      results.current?.scrollTo({ top: 0 });
    } catch {
      // The drawing carries on server-side, so a dropped connection doesn't lose it.
      setError("The connection dropped. Refresh in a minute to see your logos.");
    } finally {
      setBusy(false);
    }
  }

  function create(e: FormEvent) {
    e.preventDefault();
    if (!busy && prompt.trim().length >= 3) void request(prompt);
  }

  function applyChange(e: FormEvent) {
    e.preventDefault();
    if (!busy && editing && change.trim().length >= 3) void request(change, editing);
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
            {busy && !editing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {busy && !editing ? "Drawing 4 options…" : "Create 4 options"}
          </Button>
          <p className="text-xs text-muted-foreground">Tip: put the exact words you want on it in &quot;quotes&quot;.</p>
        </form>
        {busy && <p className="mt-2 text-xs text-muted-foreground">This usually takes under a minute.</p>}
        {error && (
          <p role="alert" className="mt-2 text-xs text-destructive">
            {error}
          </p>
        )}
        {editing && (
        <form ref={editor} onSubmit={applyChange} className="mt-3 space-y-2 rounded-lg border border-primary p-2">
          <div className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={editing.url} alt="The logo you're changing" className="h-14 w-14 shrink-0 rounded-md bg-[#c9ccd1] object-contain p-1" />
            <p className="text-xs font-medium">What should change on this logo?</p>
          </div>
          <Input
            value={change}
            maxLength={300}
            onChange={(e) => setChange(e.target.value)}
            placeholder="Add 2027, make the trees green…"
            aria-label="What should change"
          />
          <Button type="submit" className="w-full gap-1.5" disabled={busy || change.trim().length < 3}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Pencil className="h-4 w-4" />}
            {busy ? "Changing it…" : "Make 2 new versions"}
          </Button>
          <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={() => setEditing(null)}>
            Cancel
          </Button>
        </form>
      )}
      {sets.length > 0 && (
          <div ref={results} className="mt-3 max-h-96 space-y-3 overflow-y-auto">
            <p className="text-xs text-muted-foreground">Tap a logo to put it on your product, or the pencil to change it. Your ideas stay saved here.</p>
            {sets.map((set) => (
              <div key={set.id}>
                <p className="mb-1 truncate text-xs font-medium" title={set.prompt}>
                  {set.prompt}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {set.options.map((option, i) => (
                  <div key={option.id} className="relative">
                    <button
                      type="button"
                      aria-label={`Use option ${i + 1} for ${set.prompt}`}
                      onClick={() => onUse(option.url, option.name, set.replaces)}
                      // Mid-grey so white and black artwork both show up.
                      className="aspect-square w-full rounded-lg border border-border bg-[#c9ccd1] p-1.5 transition-colors hover:border-primary"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={option.url} alt="" loading="lazy" className="h-full w-full object-contain" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Change option ${i + 1} for ${set.prompt}`}
                      title="Change this logo"
                      disabled={busy}
                      onClick={() => {
                        setEditing(option);
                        setError("");
                      }}
                      className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full border border-border shadow-xs"
                      style={{ backgroundColor: "#fff" }}
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                  </div>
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
