"use client";

import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { customerSku, getProduct, getSide, productSizes, sizeLabel, type PrintArea, type Product } from "@/lib/designer-catalog";
import { Stage } from "./Stage";
import { removeFromCart, type CartItem } from "./cart-store";

export const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function CartItemRow({
  item,
  products,
  productImages,
  printAreaOverrides,
  readOnly = false,
}: {
  item: CartItem;
  products: Product[];
  productImages: Record<string, string>;
  printAreaOverrides: Record<string, PrintArea>;
  /** Hides the Remove button -- for read-only contexts like the checkout order summary. */
  readOnly?: boolean;
}) {
  const product = getProduct(products, item.productId);
  const catalogSide = getSide(product, "front");
  const printAreaOverride = printAreaOverrides[`${product.id}:${catalogSide.id}`];
  const side = printAreaOverride ? { ...catalogSide, printArea: printAreaOverride } : catalogSide;
  const sizeBreakdown = productSizes(product)
    .map((size) => ({ size, qty: item.quantities[size] ?? 0 }))
    .filter((s) => s.qty > 0);

  return (
    <li className="flex gap-4 rounded-xl border border-border bg-card p-4">
      <div className="h-28 w-28 shrink-0 overflow-hidden rounded-lg bg-muted">
        <Stage
          productId={product.id}
          side={side}
          productName={product.name}
          colorId={item.colorId}
          colorHex={item.colorHex}
          decoration={product.decoration}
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
          {product.brand || product.itemNumber ? (
            <p className="text-xs text-muted-foreground">
              {[product.brand, customerSku(product.itemNumber)].filter(Boolean).join(" · ")}
            </p>
          ) : null}
          {sizeBreakdown.length > 0 ? (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {sizeBreakdown.map(({ size, qty }) => (
                <span
                  key={size}
                  className="rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium"
                >
                  {sizeLabel(product, size)} <span className="text-muted-foreground">× {qty}</span>
                </span>
              ))}
            </div>
          ) : (
            <p className="mt-1.5 text-sm text-muted-foreground">No sizes selected</p>
          )}
        </div>
        <div className="flex flex-wrap items-end justify-between gap-x-2">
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
