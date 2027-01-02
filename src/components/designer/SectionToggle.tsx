import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** A section's title bar; pressing it tucks the section away or brings it back. */
export function SectionToggle({
  icon,
  title,
  open,
  onToggle,
}: {
  icon: ReactNode;
  title: string;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <h2 className="font-display text-sm font-bold uppercase tracking-wider text-muted-foreground">
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-8 w-full items-center gap-1.5 text-left uppercase">
        {icon}
        <span className="flex-1">{title}</span>
        <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} />
      </button>
    </h2>
  );
}
