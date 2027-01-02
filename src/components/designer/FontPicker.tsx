"use client";

import { Check, ChevronDown, Search } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import { cn } from "@/lib/utils";
import { FONT_CHOICES } from "./art";

/** Height of the open panel (search box plus list). */
const PANEL_HEIGHT = 300;

function matching(query: string) {
  const q = query.trim().toLowerCase();
  return q ? FONT_CHOICES.filter(([name, style]) => `${name} ${style}`.toLowerCase().includes(q)) : FONT_CHOICES;
}

/** Font box with a search field. The list always opens below it. */
export function FontPicker({ value, onChange, className }: { value: string; onChange: (font: string) => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const fonts = matching(query);

  function show() {
    const box = trigger.current?.getBoundingClientRect();
    if (box) {
      // Move the page up first if the list wouldn't fit. On phones go all the way, to leave room for the keyboard.
      const touch = window.matchMedia("(pointer: coarse)").matches;
      const room = box.top - 96;
      const short = touch ? room : box.bottom + PANEL_HEIGHT + 16 - window.innerHeight;
      if (short > 0 && room > 0) window.scrollBy({ top: Math.min(short, room), behavior: "instant" });
    }
    setQuery("");
    setActive(Math.max(0, FONT_CHOICES.findIndex(([name]) => name === value)));
    setOpen(true);
  }

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  function pick(name: string) {
    onChange(name);
    close();
  }

  useEffect(() => {
    if (!open) return;
    // Not on touch screens: the keyboard would pop up over the list before it's been seen.
    if (!window.matchMedia("(pointer: coarse)").matches) search.current?.focus({ preventScroll: true });
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", outside);
    return () => window.removeEventListener("pointerdown", outside);
  }, [open]);

  // Keep the highlighted font in view, scrolling only the list and never the page.
  useEffect(() => {
    const box = list.current;
    const row = box?.children[active] as HTMLElement | undefined;
    if (!open || !box || !row) return;
    if (row.offsetTop < box.scrollTop) box.scrollTop = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) {
      box.scrollTop = row.offsetTop + row.offsetHeight - box.clientHeight;
    }
  }, [open, active, query]);

  function onKeyDown(e: KeyboardEvent) {
    if (!open) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => Math.min(fonts.length - 1, Math.max(0, i + step)));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const font = fonts[active];
      if (font) pick(font[0]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <div ref={root} className={cn("relative min-w-0", className)} onKeyDown={onKeyDown}>
      <button
        ref={trigger}
        type="button"
        role="combobox"
        aria-label="Font"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => (open ? setOpen(false) : show())}
        className="flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input px-3 text-sm shadow-xs"
      >
        <span className="truncate" style={{ fontFamily: `"${value}"` }}>
          {value}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
      </button>
      {open && (
        <div className="absolute left-0 top-full z-50 mt-1 w-64 min-w-full rounded-md border border-border bg-popover text-popover-foreground shadow-md">
          <div className="flex items-center gap-2 border-b border-border px-2">
            <Search className="h-4 w-4 shrink-0 opacity-50" />
            <input
              ref={search}
              type="text"
              aria-label="Search fonts"
              aria-controls={id}
              aria-activedescendant={fonts[active] ? `${id}-${active}` : undefined}
              placeholder="Search: name, script, western…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              // 16px keeps iPhones from zooming in on the box.
              className="h-10 w-full min-w-0 border-0 text-base outline-none"
            />
          </div>
          <ul ref={list} id={id} role="listbox" aria-label="Fonts" className="relative max-h-60 overflow-y-auto overscroll-contain p-1">
            {fonts.map(([name, style], i) => (
              <li
                key={name}
                id={`${id}-${i}`}
                role="option"
                aria-selected={name === value}
                aria-label={name}
                onPointerMove={() => setActive(i)}
                // Keeps the keyboard focus in the search box.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(name)}
                className={cn("flex h-9 cursor-pointer items-center gap-2 rounded-sm px-2 text-base", i === active && "bg-accent text-accent-foreground")}
                // Rows out of sight aren't drawn, so their fonts aren't downloaded until scrolled to.
                style={{ contentVisibility: "auto", containIntrinsicSize: "auto 36px" }}
              >
                <span className="min-w-0 flex-1 truncate" style={{ fontFamily: `"${name}"` }}>
                  {name}
                </span>
                <span className="shrink-0 text-[11px] text-muted-foreground">{style}</span>
                <Check className={cn("h-4 w-4 shrink-0", name !== value && "invisible")} />
              </li>
            ))}
          </ul>
          {fonts.length === 0 && <p className="px-3 pb-3 text-sm text-muted-foreground">No fonts match that.</p>}
        </div>
      )}
    </div>
  );
}
