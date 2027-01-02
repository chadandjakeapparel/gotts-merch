import { Truck } from "lucide-react";

import { cn } from "@/lib/utils";

/** Every designer price has delivery built in, and checkout adds nothing on top of it. */
export function ShippingIncluded({ className }: { className?: string }) {
  return (
    <p
      className={cn("flex items-center gap-2 rounded-lg border border-success/40 bg-success/10 px-3 py-2 text-sm font-semibold text-success", className)}
      data-testid="shipping-included"
    >
      <Truck aria-hidden="true" className="h-4 w-4 shrink-0" />
      <span>Shipping included. No extra fees.</span>
    </p>
  );
}
