"use client";

import { ShoppingCart, Trash2 } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { getProduct, getSide } from "@/lib/designer-catalog";
import { Stage } from "./Stage";
import { removeFromCart, useCart } from "./cart-store";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function CartApp({ productImages }: { productImages: Record<string, string> }) {
  const cart = useCart();
  const total = cart.reduce((sum, item) => sum + item.totalCents, 0);

  if (!cart.length) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <ShoppingCart className="mx-auto h-10 w-10 text-muted-foreground" />
        <h1 className="mt-4 font-display text-2xl font-extrabold">Your cart is empty</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Design something custom and add it to your cart to check out.
        </p>
        <Button className="mt-6" asChild>
          <Link href="/product_design_tool">Start designing</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <h1 className="font-display text-2xl font-extrabold">Your cart</h1>
      <ul className="mt-6 space-y-4">
        {cart.map((item) => {
          const product = getProduct(item.productId);
          const side = getSide(product, "front");
          const sizeLine = Object.entries(item.quantities)
            .filter(([, qty]) => qty > 0)
            .map(([size, qty]) => `${qty} × ${size}`)
            .join(", ");
          return (
            <li
              key={item.id}
              className="flex gap-4 rounded-xl border border-border bg-card p-4"
            >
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
                  <Button
                    variant="ghost"
                    size="sm"
                    className="gap-1.5 text-muted-foreground"
                    onClick={() => removeFromCart(item.id)}
                  >
                    <Trash2 className="h-4 w-4" />
                    Remove
                  </Button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="mt-6 flex items-center justify-between border-t border-border pt-4">
        <span className="font-semibold">Total</span>
        <span className="font-display text-2xl font-extrabold">{money.format(total / 100)}</span>
      </div>

      <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" asChild>
          <Link href="/product_design_tool">Add another item</Link>
        </Button>
        <Button asChild>
          <Link href="/checkout">Checkout</Link>
        </Button>
      </div>
    </div>
  );
}
