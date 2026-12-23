"use client";

import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getProduct, getSide, type PrintArea } from "@/lib/designer-catalog";
import { Stage } from "./Stage";
import { removeFromCart, type CartItem } from "./cart-store";

export const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function CartItemRow({
  item,
  productImages,
  printAreaOverrides,
  readOnly = false,
}: {
  item: CartItem;
  productImages: Record<string, string>;
  printAreaOverrides: Record<string, PrintArea>;
  /** Hides the Remove button -- for read-only contexts like the checkout order summary. */
  readOnly?: boolean;
}) {
  const product = getProduct(item.productId);
  const catalogSide = getSide(product, "front");
  const printAreaOverride = printAreaOverrides[`${product.id}:${catalogSide.id}`];
  const side = printAreaOverride ? { ...catalogSide, printArea: printAreaOverride } : catalogSide;
  const sizeLine = Object.entries(item.quantities)
    .filter(([, qty]) => qty > 0)
    .map(([size, qty]) => `${qty} × ${size}`)
    .join(", ");

  return (
    <li className="flex gap-4 rounded-xl border border-border bg-card p-4">
      <div className="h-28 w-28 shrink-0 overflow-hidden rounded-lg bg-muted">
        <Stage
          side={side}
          productName={product.name}
          colorId={item.colorId}
          colorHex={item.colorHex}
          imageOverrides={productImages}
          elements={item.design.sides.front ?? []}
          selectedId={null}
          onSelect={() => {}}
          onTransform={() => {}}
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-between">
        <div>
          <p className="font-semibold">
            {product.name} <span className="font-normal text-muted-foreground">— {item.colorName}</span>
          </p>
          <p className="text-sm text-muted-foreground">{sizeLine || "No sizes selected"}</p>
        </div>
        <div className="flex items-end justify-between">
          <span className="font-display text-lg font-bold">{money.format(item.totalCents / 100)}</span>
          {!readOnly && (
            <Button
              variant="ghost"
              size="sm"
              className="gap-1.5 text-muted-foreground"
              onClick={() => removeFromCart(item.id)}
            >
              <Trash2 className="h-4 w-4" />
              Remove
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}
