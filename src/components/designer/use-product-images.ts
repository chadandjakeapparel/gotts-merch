"use client";

import { useEffect, useState } from "react";
import type { PrintArea } from "@/lib/designer-catalog";

interface ProductDetail {
  printAreas: Record<string, PrintArea>;
  images: Record<string, string>;
}

const EMPTY: ProductDetail = { printAreas: {}, images: {} };
const cache = new Map<string, ProductDetail>();
const inflight = new Map<string, Promise<ProductDetail>>();

function fetchOne(productId: string): Promise<ProductDetail> {
  const cached = cache.get(productId);
  if (cached) return Promise.resolve(cached);
  const existing = inflight.get(productId);
  if (existing) return existing;
  const promise = fetch(`/api/designer-products/${productId}`)
    .then((r) => (r.ok ? r.json() : EMPTY))
    .catch(() => EMPTY)
    .then((detail: ProductDetail) => {
      cache.set(productId, detail);
      inflight.delete(productId);
      return detail;
    });
  inflight.set(productId, promise);
  return promise;
}

/**
 * Fetches (and caches) image overrides + print areas for a small, specific
 * set of products -- whatever's actually in someone's cart -- instead of
 * every page that might render a cart item loading every product's. Missing
 * or not-yet-fetched data just falls back to the usual tinted-placeholder /
 * default-print-area behavior, so there's no separate loading state to show.
 */
export function useProductImagesFor(productIds: string[]): ProductDetail {
  const key = Array.from(new Set(productIds)).sort().join(",");
  const [, setTick] = useState(0);

  useEffect(() => {
    const ids = key ? key.split(",") : [];
    const missing = ids.filter((id) => !cache.has(id));
    if (!missing.length) return;
    let cancelled = false;
    Promise.all(missing.map(fetchOne)).then(() => {
      if (!cancelled) setTick((n) => n + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [key]);

  const printAreas: Record<string, PrintArea> = {};
  const images: Record<string, string> = {};
  for (const id of key ? key.split(",") : []) {
    const detail = cache.get(id);
    if (!detail) continue;
    Object.assign(printAreas, detail.printAreas);
    Object.assign(images, detail.images);
  }
  return { printAreas, images };
}
