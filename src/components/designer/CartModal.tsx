"use client";

import { ShoppingCart, X } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import type { Product } from "@/lib/designer-catalog";
import { ShippingIncluded } from "./ShippingIncluded";
import { CartItemRow, money } from "./CartItemRow";
import { useCart } from "./cart-store";
import { useProductImagesFor } from "./use-product-images";

export function CartModal({
  open,
  onClose,
  products,
}: {
  open: boolean;
  onClose: () => void;
  products: Product[];
}) {
  const cart = useCart();
  const total = cart.reduce((sum, item) => sum + item.totalCents, 0);
  const { images: productImages, printAreas: printAreaOverrides } = useProductImagesFor(
    cart.map((item) => item.productId),
  );

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Your cart"
    >
      <div
        className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-2xl bg-background shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 className="font-display text-lg font-extrabold">Your cart</h2>
          <Button variant="ghost" size="icon" aria-label="Close cart" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {!cart.length ? (
            <div className="py-10 text-center">
              <ShoppingCart className="mx-auto h-8 w-8 text-muted-foreground" />
              <p className="mt-3 text-sm text-muted-foreground">Your cart is empty.</p>
            </div>
          ) : (
            <ul className="space-y-3">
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
          )}
        </div>

        {cart.length > 0 && (
          <div className="border-t border-border px-5 py-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="font-semibold">Total</span>
              <span className="font-display text-xl font-extrabold">{money.format(total / 100)}</span>
            </div>
            <ShippingIncluded className="mb-3" />
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={onClose}>
                Keep designing
              </Button>
              <Button className="flex-1" asChild>
                <Link href="/checkout">Checkout</Link>
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
