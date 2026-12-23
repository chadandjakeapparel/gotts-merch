"use client";

import { useState } from "react";
import { PRODUCTS, sidePhotoUrl } from "@/lib/designer-catalog";
import { api } from "./api";

type CellStatus = "idle" | "uploading" | "error";

export function DesignerProductsApp({ initial }: { initial: Record<string, string> }) {
  const [images, setImages] = useState<Record<string, string>>(initial);
  const [productId, setProductId] = useState(PRODUCTS[0].id);
  const [status, setStatus] = useState<Record<string, CellStatus>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  const product = PRODUCTS.find((p) => p.id === productId) ?? PRODUCTS[0];
  const photoSides = product.sides.filter((s) => s.id === "front" || s.id === "back");

  async function handleUpload(sideId: string, colorId: string, file: File) {
    const side = photoSides.find((s) => s.id === sideId);
    if (!side) return;
    const key = sidePhotoUrl(side, colorId);
    setStatus((s) => ({ ...s, [key]: "uploading" }));
    setErrors((e) => ({ ...e, [key]: "" }));
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("productId", product.id);
      formData.append("side", sideId);
      formData.append("colorId", colorId);
      const response = await fetch("/api/portal/admin/designer-products", { method: "POST", body: formData });
      const data = (await response.json()) as { ok: boolean; key?: string; url?: string; error?: string };
      if (!data.ok || !data.url || !data.key) throw new Error(data.error || "Upload failed.");
      setImages((prev) => ({ ...prev, [data.key!]: data.url! }));
      setStatus((s) => ({ ...s, [key]: "idle" }));
    } catch (err) {
      setStatus((s) => ({ ...s, [key]: "error" }));
      setErrors((e) => ({ ...e, [key]: err instanceof Error ? err.message : "Upload failed." }));
    }
  }

  async function handleRemove(sideId: string, colorId: string) {
    const side = photoSides.find((s) => s.id === sideId);
    if (!side) return;
    const key = sidePhotoUrl(side, colorId);
    try {
      await api("DELETE", "/api/portal/admin/designer-products", { productId: product.id, side: sideId, colorId });
      setImages((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    } catch (err) {
      setErrors((e) => ({ ...e, [key]: err instanceof Error ? err.message : "Couldn't remove that photo." }));
    }
  }

  return (
    <div className="portal-crm">
      <div className="portal-title-row">
        <div>
          <span className="portal-eyebrow">Staff</span>
          <h1>Designer product photos</h1>
          <p className="portal-hint">
            Upload a real photo for any product, side, and color -- it replaces the recolored placeholder on{" "}
            <code>/product_design_tool</code> right away. Left Sleeve and Right Sleeve reuse the Front photo, cropped
            in. Anything you don&apos;t upload yet just keeps showing the placeholder.
          </p>
        </div>
      </div>

      <nav aria-label="Product" className="portal-tabs" role="tablist">
        {PRODUCTS.map((p) => (
          <button aria-selected={p.id === product.id} key={p.id} onClick={() => setProductId(p.id)} role="tab" type="button">
            {p.name}
          </button>
        ))}
      </nav>

      {photoSides.map((side) => (
        <section key={side.id}>
          <h2>{side.label}</h2>
          <div className="portal-photo-grid">
            {product.colors.map((color) => {
              const key = sidePhotoUrl(side, color.id);
              const url = images[key];
              const cellStatus = status[key] ?? "idle";
              return (
                <div className="portal-photo-cell" key={color.id}>
                  <div
                    aria-hidden="true"
                    className="portal-photo-swatch"
                    style={{ background: url ? `url(${url}) center/contain no-repeat` : color.hex }}
                  />
                  <p style={{ fontWeight: 600 }}>{color.name}</p>
                  <p className="portal-hint">{url ? "Real photo" : "Placeholder (tinted)"}</p>
                  <label className="portal-field">
                    {url ? "Replace photo" : "Upload photo"}
                    <input
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void handleUpload(side.id, color.id, file);
                        e.target.value = "";
                      }}
                      type="file"
                    />
                  </label>
                  {cellStatus === "uploading" ? <p className="portal-hint">Uploading…</p> : null}
                  {cellStatus === "error" ? (
                    <p className="portal-msg err" role="alert">
                      {errors[key]}
                    </p>
                  ) : null}
                  {url ? (
                    <button className="portal-link" onClick={() => void handleRemove(side.id, color.id)} type="button">
                      Remove photo
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
