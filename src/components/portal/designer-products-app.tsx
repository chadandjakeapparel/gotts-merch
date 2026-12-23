"use client";

import { useState } from "react";
import { PRODUCTS, sidePhotoUrl, type PrintArea } from "@/lib/designer-catalog";
import { api } from "./api";
import { PrintAreaEditor } from "./print-area-editor";

type CellStatus = "idle" | "uploading" | "error";
type SaveStatus = "idle" | "saving" | "saved" | "error";

function keyFor(productId: string, sideId: string) {
  return `${productId}:${sideId}`;
}

function buildAreas(overrides: Record<string, PrintArea>): Record<string, PrintArea> {
  const all: Record<string, PrintArea> = {};
  for (const p of PRODUCTS) {
    for (const s of p.sides) {
      const key = keyFor(p.id, s.id);
      all[key] = overrides[key] ?? s.printArea;
    }
  }
  return all;
}

function sameArea(a: PrintArea, b: PrintArea) {
  return a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;
}

export function DesignerProductsApp({
  initialImages,
  initialPrintAreas,
}: {
  initialImages: Record<string, string>;
  initialPrintAreas: Record<string, PrintArea>;
}) {
  const [images, setImages] = useState<Record<string, string>>(initialImages);
  const [productId, setProductId] = useState(PRODUCTS[0].id);
  const [status, setStatus] = useState<Record<string, CellStatus>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [printAreas, setPrintAreas] = useState(() => buildAreas(initialPrintAreas));
  const [savedPrintAreas, setSavedPrintAreas] = useState(() => buildAreas(initialPrintAreas));
  const [activeSideId, setActiveSideId] = useState(PRODUCTS[0].sides[0].id);
  const [previewColorId, setPreviewColorId] = useState(PRODUCTS[0].colors[0].id);
  const [paSaveStatus, setPaSaveStatus] = useState<Record<string, SaveStatus>>({});
  const [paError, setPaError] = useState<Record<string, string>>({});

  const product = PRODUCTS.find((p) => p.id === productId) ?? PRODUCTS[0];
  const photoSides = product.sides.filter((s) => s.id === "front" || s.id === "back");
  const activeSide = product.sides.find((s) => s.id === activeSideId) ?? product.sides[0];
  const previewColor = product.colors.find((c) => c.id === previewColorId) ?? product.colors[0];

  function selectProduct(next: typeof product) {
    setProductId(next.id);
    setActiveSideId(next.sides[0].id);
    setPreviewColorId(next.colors[0].id);
  }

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

  async function handleSavePrintArea() {
    const key = keyFor(product.id, activeSide.id);
    const area = printAreas[key];
    setPaSaveStatus((s) => ({ ...s, [key]: "saving" }));
    setPaError((e) => ({ ...e, [key]: "" }));
    try {
      await api("PUT", "/api/portal/admin/designer-print-areas", { productId: product.id, side: activeSide.id, ...area });
      setSavedPrintAreas((prev) => ({ ...prev, [key]: area }));
      setPaSaveStatus((s) => ({ ...s, [key]: "saved" }));
    } catch (err) {
      setPaSaveStatus((s) => ({ ...s, [key]: "error" }));
      setPaError((e) => ({ ...e, [key]: err instanceof Error ? err.message : "Couldn't save that." }));
    }
  }

  async function handleResetPrintArea() {
    const key = keyFor(product.id, activeSide.id);
    try {
      await api("DELETE", "/api/portal/admin/designer-print-areas", { productId: product.id, side: activeSide.id });
      setPrintAreas((prev) => ({ ...prev, [key]: activeSide.printArea }));
      setSavedPrintAreas((prev) => ({ ...prev, [key]: activeSide.printArea }));
      setPaSaveStatus((s) => ({ ...s, [key]: "idle" }));
    } catch (err) {
      setPaError((e) => ({ ...e, [key]: err instanceof Error ? err.message : "Couldn't reset that." }));
    }
  }

  const paKey = keyFor(product.id, activeSide.id);
  const paArea = printAreas[paKey];
  const paDirty = !sameArea(paArea, savedPrintAreas[paKey]);
  const paIsDefault = sameArea(paArea, activeSide.printArea) && sameArea(savedPrintAreas[paKey], activeSide.printArea);
  const previewPhotoKey = sidePhotoUrl(activeSide, previewColor.id);
  const previewUrl = images[previewPhotoKey];

  return (
    <div className="portal-crm">
      <div className="portal-title-row">
        <div>
          <span className="portal-eyebrow">Staff</span>
          <h1>Designer products</h1>
          <p className="portal-hint">
            Upload a real photo for any product, side, and color -- it replaces the recolored placeholder on{" "}
            <code>/product_design_tool</code> right away. Left Sleeve and Right Sleeve reuse the Front photo, cropped
            in. Below that, drag the box on each side to set where a customer&apos;s design is allowed to sit --
            that box is the same for every color of that product, since only the photo changes between colors.
          </p>
        </div>
      </div>

      <nav aria-label="Product" className="portal-tabs" role="tablist">
        {PRODUCTS.map((p) => (
          <button aria-selected={p.id === product.id} key={p.id} onClick={() => selectProduct(p)} role="tab" type="button">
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

      <section>
        <h2>Print area</h2>
        <p className="portal-hint">
          This box is the same for every color of {product.name.toLowerCase()} -- only the photo underneath changes
          when you switch the preview color below.
        </p>

        <div className="portal-row" role="tablist" aria-label="Side">
          {product.sides.map((s) => (
            <button
              className="portal-btn small"
              aria-pressed={s.id === activeSide.id}
              key={s.id}
              onClick={() => setActiveSideId(s.id)}
              type="button"
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="portal-row" style={{ alignItems: "flex-start", gap: 20 }}>
          <PrintAreaEditor
            area={paArea}
            colorHex={previewColor.hex}
            imageSrc={previewUrl ?? activeSide.image}
            onChange={(next) => setPrintAreas((prev) => ({ ...prev, [paKey]: next }))}
            tinted={!previewUrl}
          />

          <div style={{ minWidth: 200 }}>
            <label className="portal-field">
              Preview color
              <select onChange={(e) => setPreviewColorId(e.target.value)} value={previewColor.id}>
                {product.colors.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>

            <p className="portal-hint">
              Left {paArea.left.toFixed(0)}% · Top {paArea.top.toFixed(0)}% · Width {paArea.width.toFixed(0)}% ·
              Height {paArea.height.toFixed(0)}%
            </p>

            <div className="portal-row-actions">
              <button className="portal-btn primary" disabled={!paDirty} onClick={() => void handleSavePrintArea()} type="button">
                Save
              </button>
              <button className="portal-btn" disabled={paIsDefault} onClick={() => void handleResetPrintArea()} type="button">
                Reset to default
              </button>
            </div>
            {paSaveStatus[paKey] === "saved" && !paDirty ? <p className="portal-hint">Saved.</p> : null}
            {paSaveStatus[paKey] === "error" ? (
              <p className="portal-msg err" role="alert">
                {paError[paKey]}
              </p>
            ) : null}
          </div>
        </div>
      </section>
    </div>
  );
}
