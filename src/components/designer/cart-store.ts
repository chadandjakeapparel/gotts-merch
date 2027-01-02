"use client";

import { useSyncExternalStore } from "react";
import type { Design } from "./design-state";

export interface CartItem {
  id: string;
  productId: string;
  productName: string;
  colorId: string;
  colorName: string;
  colorHex: string;
  design: Design;
  quantities: Record<string, number>;
  rushId: string | null;
  /** Ties this item to its saved virtual proofs. */
  proofKey?: string;
  totalCents: number;
  addedAt: number;
}

const KEY = "gm_cart_v1";
type Listener = () => void;
const listeners = new Set<Listener>();
let cache: CartItem[] | null = null;

function read(): CartItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as CartItem[]) : [];
  } catch {
    return [];
  }
}

function write(items: CartItem[]) {
  cache = items;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    // Storage can be unavailable (private browsing, quota) -- the cart
    // just won't persist across reloads, not worth surfacing an error for.
  }
  listeners.forEach((l) => l());
}

export function getCartSnapshot(): CartItem[] {
  if (cache === null) cache = read();
  return cache;
}

export function subscribeCart(listener: Listener): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      cache = null;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function addToCart(item: Omit<CartItem, "id" | "addedAt">) {
  const full: CartItem = { ...item, id: crypto.randomUUID(), addedAt: Date.now() };
  write([...getCartSnapshot(), full]);
}

export function removeFromCart(id: string) {
  write(getCartSnapshot().filter((i) => i.id !== id));
}

export function updateCartQuantities(id: string, quantities: Record<string, number>, totalCents: number) {
  write(getCartSnapshot().map((i) => (i.id === id ? { ...i, quantities, totalCents } : i)));
}

export function clearCart() {
  write([]);
}

export function useCart(): CartItem[] {
  return useSyncExternalStore(subscribeCart, getCartSnapshot, () => []);
}
