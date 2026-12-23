"use client";

import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";

interface Suggestion {
  placeId: string;
  mainText: string;
  secondaryText: string;
}

export interface ResolvedAddress {
  line1: string;
  city: string;
  state: string;
  zip: string;
  country: string;
}

/**
 * A street-address input with Shopify-style suggestions as you type. If
 * GOOGLE_PLACES_API_KEY isn't configured server-side, /api/places/autocomplete
 * always returns an empty list, so this just behaves like a plain Input.
 */
export function AddressAutocomplete({
  id,
  value,
  onChange,
  onResolved,
  placeholder,
  required,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onResolved: (address: ResolvedAddress) => void;
  placeholder?: string;
  required?: boolean;
}) {
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(-1);
  const sessionToken = useRef(crypto.randomUUID());
  const containerRef = useRef<HTMLDivElement>(null);
  const suppressNextFetch = useRef(false);

  useEffect(() => {
    if (suppressNextFetch.current) {
      suppressNextFetch.current = false;
      return;
    }
    if (value.trim().length < 4) {
      setSuggestions([]);
      setOpen(false);
      return;
    }
    const handle = setTimeout(async () => {
      try {
        const res = await fetch("/api/places/autocomplete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ input: value, sessionToken: sessionToken.current }),
        });
        const data = await res.json();
        const list: Suggestion[] = data.suggestions ?? [];
        setSuggestions(list);
        setOpen(list.length > 0);
        setHighlighted(-1);
      } catch {
        setSuggestions([]);
        setOpen(false);
      }
    }, 300);
    return () => clearTimeout(handle);
  }, [value]);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  async function pick(s: Suggestion) {
    suppressNextFetch.current = true;
    onChange(s.mainText);
    setOpen(false);
    setSuggestions([]);
    try {
      const res = await fetch("/api/places/details", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ placeId: s.placeId, sessionToken: sessionToken.current }),
      });
      const data = await res.json();
      if (data.ok && data.address) {
        suppressNextFetch.current = true;
        onResolved(data.address as ResolvedAddress);
      }
    } catch {
      // Keep the typed text -- the customer can still fill the rest in by hand.
    } finally {
      sessionToken.current = crypto.randomUUID();
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <Input
        id={id}
        required={required}
        autoComplete="off"
        placeholder={placeholder}
        className="mt-1.5"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => suggestions.length > 0 && setOpen(true)}
        onKeyDown={(e) => {
          if (!open || !suggestions.length) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setHighlighted((h) => Math.min(h + 1, suggestions.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHighlighted((h) => Math.max(h - 1, 0));
          } else if (e.key === "Enter" && highlighted >= 0) {
            e.preventDefault();
            pick(suggestions[highlighted]);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
      />
      {open && suggestions.length > 0 && (
        <ul className="absolute z-20 mt-1 w-full overflow-hidden rounded-md border border-border bg-popover py-1 shadow-md">
          {suggestions.map((s, i) => (
            <li key={s.placeId}>
              <button
                type="button"
                className={`block w-full px-3 py-2 text-left text-sm ${i === highlighted ? "bg-accent" : ""}`}
                onMouseEnter={() => setHighlighted(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(s)}
              >
                <span className="font-medium">{s.mainText}</span>
                {s.secondaryText && <span className="text-muted-foreground"> {s.secondaryText}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
