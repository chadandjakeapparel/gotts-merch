"use client";

import { ShoppingCart } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { Product } from "@/lib/designer-catalog";
import { ShippingIncluded } from "./ShippingIncluded";
import { CartItemRow, money } from "./CartItemRow";
import { useCart } from "./cart-store";
import { useProductImagesFor } from "./use-product-images";

export function CartApp({ products }: { products: Product[] }) {
  const cart = useCart();
  const total = cart.reduce((sum, item) => sum + item.totalCents, 0);
  const { images: productImages, printAreas: printAreaOverrides } = useProductImagesFor(
    cart.map((item) => item.productId),
  );

  if (!cart.length) {
    return (
      <div className="gm-designer-scope mx-auto max-w-2xl px-4 py-16 text-center">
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
    <div className="gm-designer-scope mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <h1 className="font-display text-2xl font-extrabold">Your cart</h1>
      <ul className="mt-6 space-y-4">
        {cart.map((item) => (
          <CartItemRow
            key={item.id}
            item={item}
            products={products}
            productImages={productImages}
            printAreaOverrides={printAreaOverrides}
          />
        ))}
      </ul>

      <div className="mt-6 flex items-center justify-between border-t border-border pt-4">
        <span className="font-semibold">Total</span>
        <span className="font-display text-2xl font-extrabold">{money.format(total / 100)}</span>
      </div>
      <ShippingIncluded className="mt-3" />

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
