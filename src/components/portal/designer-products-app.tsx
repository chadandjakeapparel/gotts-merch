"use client";

import { useMemo, useState } from "react";
import {
  CATEGORIES,
  cleanSizeList,
  DECORATION_TYPES,
  defaultDrawing,
  DRAWINGS,
  isApparel,
  PRODUCT_TYPES,
  SIZE_OPTIONS,
  uploadedPhotoKey,
  type PrintArea,
  type Product,
  type ProductColor,
} from "@/lib/designer-catalog";
import { TAX_CATEGORIES } from "@/lib/portal/tax-categories";
import { api } from "./api";
import {
  DESIGNER_PRODUCT_TEMPLATE_EXAMPLE_ROWS,
  DESIGNER_PRODUCT_TEMPLATE_HEADERS,
  parseDesignerProductSheet,
} from "./designer-products-sheet";
import { PrintAreaEditor } from "./print-area-editor";
import { fitForm } from "@/lib/upload-form";

type CellStatus = "idle" | "uploading" | "error";
type SaveStatus = "idle" | "saving" | "saved" | "error";

function keyFor(productId: string, sideId: string) {
  return `${productId}:${sideId}`;
}

function buildAreas(products: Product[], overrides: Record<string, PrintArea>): Record<string, PrintArea> {
  const all: Record<string, PrintArea> = {};
  for (const p of products) {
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

function downloadFile(filename: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function toCsv(rows: string[][]): string {
  const cell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return rows.map((r) => r.map(cell).join(",")).join("\r\n");
}

function downloadProductTemplate() {
  downloadFile(
    "designer-products-template.csv",
    toCsv([DESIGNER_PRODUCT_TEMPLATE_HEADERS, ...DESIGNER_PRODUCT_TEMPLATE_EXAMPLE_ROWS]),
    "text/csv;charset=utf-8;",
  );
}

const DEFAULT_NEW_COLOR_HEX = "#888888";
/** A pale, frosted-plastic shade: what most non-apparel items start as. */
const DEFAULT_FINISH_HEX = "#eef2f4";

function DecorationField({ value, onChange }: { value: string; onChange: (decoration: string) => void }) {
  return (
    <label className="portal-field">
      Decoration
      <select onChange={(e) => onChange(e.target.value)} value={value}>
        {DECORATION_TYPES.map((d) => (
          <option key={d} value={d}>{d}</option>
        ))}
      </select>
    </label>
  );
}

function SizeChecks({ value, onChange }: { value: string[]; onChange: (sizes: string[]) => void }) {
  return (
    <div className="portal-field" style={{ marginTop: 12 }}>
      <span>Available sizes</span>
      <div className="portal-row" style={{ flexWrap: "wrap", gap: 10 }}>
        {SIZE_OPTIONS.map((size) => (
          <label key={size} style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <input
              checked={value.includes(size)}
              onChange={(e) => onChange(e.target.checked ? [...value, size] : value.filter((s) => s !== size))}
              type="checkbox"
            />
            {size}
          </label>
        ))}
      </div>
    </div>
  );
}

/** Sizes for anything that isn't a garment, typed as a list. */
function OptionsField({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  return (
    <label className="portal-field" style={{ marginTop: 12, maxWidth: 420 }}>
      Sizes or options, separated by commas
      <input onChange={(e) => onChange(e.target.value)} placeholder="e.g. 12 oz, 16 oz, 20 oz" type="text" value={value} />
      <span className="portal-muted small">Leave blank if it only comes one way.</span>
    </label>
  );
}

/** The filters a product shows up under on the product page; it can have several. */
function TagPicker({ value, onChange }: { value: string[]; onChange: (tags: string[]) => void }) {
  return (
    <div className="portal-field" style={{ marginTop: 12 }}>
      <span>Item types (filters on the product page)</span>
      <div className="portal-row" style={{ flexWrap: "wrap", gap: 12 }}>
        {PRODUCT_TYPES.map((tag) => (
          <label key={tag} style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <input
              checked={value.includes(tag)}
              onChange={(e) => onChange(e.target.checked ? [...value, tag] : value.filter((t) => t !== tag))}
              type="checkbox"
            />
            {tag}
          </label>
        ))}
      </div>
    </div>
  );
}

export function DesignerProductsApp({
  initialProducts,
  initialImages,
  initialPrintAreas,
  initialColors,
}: {
  initialProducts: Product[];
  initialImages: Record<string, string>;
  initialPrintAreas: Record<string, PrintArea>;
  initialColors: Record<string, ProductColor[]>;
}) {
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [images, setImages] = useState<Record<string, string>>(initialImages);
  const [productId, setProductId] = useState(initialProducts[0].id);
  const [status, setStatus] = useState<Record<string, CellStatus>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [printAreas, setPrintAreas] = useState(() => buildAreas(initialProducts, initialPrintAreas));
  const [savedPrintAreas, setSavedPrintAreas] = useState(() => buildAreas(initialProducts, initialPrintAreas));
  const [activeSideId, setActiveSideId] = useState(initialProducts[0].sides[0].id);
  const [previewColorId, setPreviewColorId] = useState(
    initialColors[initialProducts[0].id]?.[0]?.id ?? initialProducts[0].colors[0]?.id ?? "white",
  );
  const [paSaveStatus, setPaSaveStatus] = useState<Record<string, SaveStatus>>({});
  const [paError, setPaError] = useState<Record<string, string>>({});

  const [colorOverrides, setColorOverrides] = useState<Record<string, ProductColor[]>>(initialColors);
  const [colorDrafts, setColorDrafts] = useState<Record<string, { name: string; hex: string }>>({});
  const [colorSaveStatus, setColorSaveStatus] = useState<Record<string, SaveStatus>>({});
  const [colorError, setColorError] = useState<Record<string, string>>({});
  const [newColorName, setNewColorName] = useState("");
  const [newColorHex, setNewColorHex] = useState(DEFAULT_NEW_COLOR_HEX);
  const [addColorStatus, setAddColorStatus] = useState<SaveStatus>("idle");
  const [addColorError, setAddColorError] = useState("");

  const [newName, setNewName] = useState("");
  const [newCategory, setNewCategory] = useState("Apparel");
  const [newDescription, setNewDescription] = useState("");
  const [newSizes, setNewSizes] = useState<string[]>([]);
  const [newOptions, setNewOptions] = useState("");
  const [newFinish, setNewFinish] = useState("");
  const [newFinishHex, setNewFinishHex] = useState(DEFAULT_FINISH_HEX);
  const [newDrawing, setNewDrawing] = useState("");
  const [newTags, setNewTags] = useState<string[]>([]);
  const [newDecoration, setNewDecoration] = useState("Printed");
  const [newItemNumber, setNewItemNumber] = useState("");
  const [newBrand, setNewBrand] = useState("");
  const [newTaxCategory, setNewTaxCategory] = useState("");
  const [createStatus, setCreateStatus] = useState<SaveStatus>("idle");
  const [createError, setCreateError] = useState("");

  const [detailsDraft, setDetailsDraft] = useState({
    name: initialProducts[0].name,
    itemNumber: initialProducts[0].itemNumber ?? "",
    brand: initialProducts[0].brand ?? "",
    taxCategory: initialProducts[0].taxCategory ?? "",
    tags: initialProducts[0].tags ?? [],
    decoration: initialProducts[0].decoration ?? ("Printed" as string),
    sizes: initialProducts[0].sizes.join(", "),
  });
  const [detailsSaveStatus, setDetailsSaveStatus] = useState<SaveStatus>("idle");
  const [detailsError, setDetailsError] = useState("");

  const [importText, setImportText] = useState("");
  const [importRows, setImportRows] = useState<ReturnType<typeof parseDesignerProductSheet>["rows"] | null>(null);
  const [importProblems, setImportProblems] = useState<string[]>([]);
  const [importStatus, setImportStatus] = useState<SaveStatus>("idle");
  const [importError, setImportError] = useState("");
  const [importOpen, setImportOpen] = useState(false);

  const [productQuery, setProductQuery] = useState("");
  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.itemNumber ?? "").toLowerCase().includes(q) ||
        (p.brand ?? "").toLowerCase().includes(q) ||
        (p.tags ?? []).some((t) => t.toLowerCase().includes(q)),
    );
  }, [products, productQuery]);

  const product = products.find((p) => p.id === productId) ?? products[0];
  const photoSides = product.sides;
  const activeSide = product.sides.find((s) => s.id === activeSideId) ?? product.sides[0];

  function colorsFor(p: Product): ProductColor[] {
    return colorOverrides[p.id] ?? p.colors;
  }

  const colors = colorsFor(product);
  const previewColor = colors.find((c) => c.id === previewColorId) ?? colors[0];

  function selectProduct(next: typeof product) {
    setProductId(next.id);
    setActiveSideId(next.sides[0].id);
    setPreviewColorId(colorsFor(next)[0]?.id ?? "white");
    setColorDrafts({});
    setColorError({});
    setColorSaveStatus({});
    setNewColorName("");
    setNewColorHex(DEFAULT_NEW_COLOR_HEX);
    setAddColorStatus("idle");
    setAddColorError("");
    setDetailsDraft({ name: next.name, itemNumber: next.itemNumber ?? "", brand: next.brand ?? "", taxCategory: next.taxCategory ?? "", tags: next.tags ?? [], decoration: next.decoration ?? "Printed", sizes: next.sizes.join(", ") });
    setDetailsSaveStatus("idle");
    setDetailsError("");
  }

  function draftFor(c: ProductColor) {
    return colorDrafts[c.id] ?? { name: c.name, hex: c.hex };
  }

  async function handleSaveColor(c: ProductColor) {
    const draft = draftFor(c);
    setColorSaveStatus((s) => ({ ...s, [c.id]: "saving" }));
    setColorError((e) => ({ ...e, [c.id]: "" }));
    try {
      const { color } = await api<{ color: ProductColor }>(
        "PUT",
        "/api/portal/admin/designer-product-colors",
        { productId: product.id, colorId: c.id, name: draft.name, hex: draft.hex },
      );
      setColorOverrides((prev) => ({
        ...prev,
        [product.id]: colorsFor(product).map((x) => (x.id === c.id ? color : x)),
      }));
      setColorDrafts((prev) => {
        const next = { ...prev };
        delete next[c.id];
        return next;
      });
      setColorSaveStatus((s) => ({ ...s, [c.id]: "saved" }));
    } catch (err) {
      setColorSaveStatus((s) => ({ ...s, [c.id]: "error" }));
      setColorError((e) => ({ ...e, [c.id]: err instanceof Error ? err.message : "Couldn't save that." }));
    }
  }

  async function handleResetColor(c: ProductColor) {
    setColorError((e) => ({ ...e, [c.id]: "" }));
    try {
      await api("DELETE", "/api/portal/admin/designer-product-colors", { productId: product.id, colorId: c.id });
      const catalogColor = product.colors.find((cc) => cc.id === c.id);
      setColorOverrides((prev) => {
        const current = colorsFor(product);
        const next = catalogColor
          ? current.map((x) => (x.id === c.id ? catalogColor : x))
          : current.filter((x) => x.id !== c.id);
        return { ...prev, [product.id]: next };
      });
      setColorDrafts((prev) => {
        const next = { ...prev };
        delete next[c.id];
        return next;
      });
      setColorSaveStatus((s) => ({ ...s, [c.id]: "idle" }));
    } catch (err) {
      setColorError((e) => ({ ...e, [c.id]: err instanceof Error ? err.message : "Couldn't remove that." }));
    }
  }

  async function handleAddColor() {
    setAddColorStatus("saving");
    setAddColorError("");
    try {
      const { color } = await api<{ color: ProductColor }>(
        "POST",
        "/api/portal/admin/designer-product-colors",
        { productId: product.id, name: newColorName, hex: newColorHex },
      );
      setColorOverrides((prev) => ({ ...prev, [product.id]: [...colorsFor(product), color] }));
      setNewColorName("");
      setNewColorHex(DEFAULT_NEW_COLOR_HEX);
      setAddColorStatus("idle");
    } catch (err) {
      setAddColorStatus("error");
      setAddColorError(err instanceof Error ? err.message : "Couldn't add that color.");
    }
  }

  /** Seeds a newly created product's sides into the print-area maps (same shape buildAreas gives every product at load) and its starter colors, then makes it the selected one. */
  function addProductLocally(p: Product, colors: ProductColor[]) {
    setProducts((prev) => [...prev, p]);
    const areas: Record<string, PrintArea> = {};
    for (const s of p.sides) areas[keyFor(p.id, s.id)] = s.printArea;
    setPrintAreas((prev) => ({ ...prev, ...areas }));
    setSavedPrintAreas((prev) => ({ ...prev, ...areas }));
    setColorOverrides((prev) => ({ ...prev, [p.id]: colors }));
    setProductQuery("");
    selectProduct(p);
  }

  async function handleCreateProduct() {
    setCreateStatus("saving");
    setCreateError("");
    try {
      const { product: created, colors } = await api<{ product: Product; colors: ProductColor[] }>(
        "POST",
        "/api/portal/admin/designer-products/catalog",
        {
          name: newName,
          category: newCategory,
          description: newDescription,
          sizes: isApparel(newCategory) ? newSizes : newOptions.split(","),
          color: isApparel(newCategory) ? "" : newFinish,
          colorHex: newFinishHex,
          drawing: isApparel(newCategory) ? "" : newDrawing || defaultDrawing(newCategory),
          itemNumber: newItemNumber,
          brand: newBrand,
          taxCategory: newTaxCategory,
          tags: newTags,
          decoration: newDecoration,
        },
      );
      addProductLocally(created, colors);
      setNewName("");
      setNewCategory("Apparel");
      setNewDescription("");
      setNewSizes([]);
      setNewOptions("");
      setNewFinish("");
      setNewFinishHex(DEFAULT_FINISH_HEX);
      setNewDrawing("");
      setNewItemNumber("");
      setNewBrand("");
      setNewTaxCategory("");
      setNewTags([]);
      setNewDecoration("Printed");
      setCreateStatus("idle");
    } catch (err) {
      setCreateStatus("error");
      setCreateError(err instanceof Error ? err.message : "Couldn't add that product.");
    }
  }

  const apparel = isApparel(product.category);
  const draftSizes = cleanSizeList(detailsDraft.sizes.split(","), product.category);
  const sizesDirty = draftSizes.join() !== product.sizes.join();
  const detailsDirty =
    sizesDirty ||
    detailsDraft.name !== product.name ||
    detailsDraft.itemNumber !== (product.itemNumber ?? "") ||
    detailsDraft.brand !== (product.brand ?? "") ||
    detailsDraft.taxCategory !== (product.taxCategory ?? "") ||
    detailsDraft.decoration !== (product.decoration ?? "Printed") ||
    [...detailsDraft.tags].sort().join() !== [...(product.tags ?? [])].sort().join();

  async function handleSaveDetails() {
    setDetailsSaveStatus("saving");
    setDetailsError("");
    try {
      const { product: updated } = await api<{ product: Product }>(
        "PUT",
        "/api/portal/admin/designer-products/overrides",
        {
          productId: product.id,
          name: detailsDraft.name,
          itemNumber: detailsDraft.itemNumber,
          brand: detailsDraft.brand,
          taxCategory: detailsDraft.taxCategory,
          tags: detailsDraft.tags,
          decoration: detailsDraft.decoration,
          // Only when changed, so a product keeps its own sizes until staff edit them.
          sizes: sizesDirty ? draftSizes : undefined,
        },
      );
      setProducts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      setDetailsDraft({
        name: updated.name,
        itemNumber: updated.itemNumber ?? "",
        brand: updated.brand ?? "",
        taxCategory: updated.taxCategory ?? "",
        tags: updated.tags ?? [],
        decoration: updated.decoration ?? "Printed",
        sizes: updated.sizes.join(", "),
      });
      setDetailsSaveStatus("saved");
    } catch (err) {
      setDetailsSaveStatus("error");
      setDetailsError(err instanceof Error ? err.message : "Couldn't save that.");
    }
  }

  function checkImportRows(value: string) {
    const result = parseDesignerProductSheet(value);
    setImportProblems(result.errors);
    setImportRows(result.errors.length ? null : result.rows);
  }

  async function handleImport() {
    if (!importRows?.length) return;
    setImportStatus("saving");
    setImportError("");
    try {
      await api("POST", "/api/portal/admin/designer-products/catalog", { rows: importRows });
      // The import can add many products at once -- simplest to just reload rather than stitch each one's defaults into every piece of local state by hand.
      window.location.reload();
    } catch (err) {
      setImportStatus("error");
      setImportError(err instanceof Error ? err.message : "Couldn't import those products.");
    }
  }

  async function handleUpload(sideId: string, colorId: string, file: File) {
    const side = photoSides.find((s) => s.id === sideId);
    if (!side) return;
    const key = uploadedPhotoKey(product.id, side, colorId);
    setStatus((s) => ({ ...s, [key]: "uploading" }));
    setErrors((e) => ({ ...e, [key]: "" }));
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("productId", product.id);
      formData.append("side", sideId);
      formData.append("colorId", colorId);
      const response = await fetch("/api/portal/admin/designer-products", { method: "POST", body: await fitForm(formData) });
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
    const key = uploadedPhotoKey(product.id, side, colorId);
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
  const previewPhotoKey = uploadedPhotoKey(product.id, activeSide, previewColor.id);
  const previewUrl = images[previewPhotoKey];

  return (
    <div className="portal-crm">
      <div className="portal-title-row">
        <div>
          <span className="portal-eyebrow">Staff</span>
          <h1>Designer products</h1>
          <p className="portal-hint">
            Upload a real photo for every product, side, and color -- Front, Back, Left Sleeve, and Right Sleeve each
            get their own photo per color. It replaces the recolored placeholder on <code>/product_design_tool</code>{" "}
            right away. Below that, drag the box on each side to set where a customer&apos;s design is allowed to sit
            -- that box is the same for every color of that product, since only the photo changes between colors.
          </p>
        </div>
      </div>

      <section>
        <h2>Add a product</h2>
        <p className="portal-hint">
          Apparel takes garment sizes and a starter color list. Drinkware, bags and other items take whatever sizes you
          type and one color or finish. Either way it shows up below with a placeholder picture you can replace with a
          photo, and reads &quot;Coming soon&quot; until it has a price in{" "}
          <a className="portal-link" href="/portal/admin/designer-pricing">Designer Pricing</a>.
        </p>
        <div className="portal-row" style={{ alignItems: "flex-end", gap: 12, flexWrap: "wrap" }}>
          <label className="portal-field">
            Name
            <input onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Youth Tee" type="text" value={newName} />
          </label>
          <label className="portal-field">
            Category
            <select
              onChange={(e) => {
                setNewCategory(e.target.value);
                setNewDrawing("");
              }}
              value={newCategory}
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="portal-field" style={{ minWidth: 220 }}>
            Description
            <input onChange={(e) => setNewDescription(e.target.value)} type="text" value={newDescription} />
          </label>
          <label className="portal-field">
            Item number
            <input onChange={(e) => setNewItemNumber(e.target.value)} placeholder="e.g. G500B" type="text" value={newItemNumber} />
          </label>
          <label className="portal-field">
            Brand
            <input onChange={(e) => setNewBrand(e.target.value)} placeholder="e.g. Gildan" type="text" value={newBrand} />
          </label>
          <DecorationField onChange={setNewDecoration} value={newDecoration} />
          <label className="portal-field">
            Tax category
            <select onChange={(e) => setNewTaxCategory(e.target.value)} value={newTaxCategory}>
              <option value="">Needs review</option>
              {TAX_CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>{c.label}</option>
              ))}
            </select>
          </label>
        </div>
        {isApparel(newCategory) ? (
          <>
            <TagPicker onChange={setNewTags} value={newTags} />
            <SizeChecks onChange={setNewSizes} value={newSizes} />
          </>
        ) : (
          <>
            <OptionsField onChange={setNewOptions} value={newOptions} />
            <div className="portal-row" style={{ alignItems: "flex-end", gap: 12, flexWrap: "wrap", marginTop: 12 }}>
              <label className="portal-field">
                Color or finish
                <input onChange={(e) => setNewFinish(e.target.value)} placeholder="e.g. Frosted" type="text" value={newFinish} />
              </label>
              <label className="portal-field">
                Shade
                <input onChange={(e) => setNewFinishHex(e.target.value)} type="color" value={newFinishHex} />
              </label>
              <label className="portal-field">
                Placeholder picture
                <select onChange={(e) => setNewDrawing(e.target.value)} value={newDrawing || defaultDrawing(newCategory)}>
                  {Object.entries(DRAWINGS).map(([id, label]) => (
                    <option key={id} value={id}>{label}</option>
                  ))}
                </select>
              </label>
            </div>
          </>
        )}
        <div className="portal-row-actions" style={{ marginTop: 12 }}>
          <button
            className="portal-btn primary"
            disabled={!newName.trim() || createStatus === "saving"}
            onClick={() => void handleCreateProduct()}
            type="button"
          >
            Add product
          </button>
          <button className="portal-btn" onClick={() => setImportOpen((v) => !v)} type="button">
            {importOpen ? "Hide bulk import" : "Bulk import from a spreadsheet"}
          </button>
        </div>
        {createError ? (
          <p className="portal-msg err" role="alert">
            {createError}
          </p>
        ) : null}

        {importOpen ? (
          <div style={{ marginTop: 16 }}>
            <p className="portal-hint">
              Paste rows copied from Excel or Google Sheets, or choose a CSV file. Columns: <strong>Name, Category,
              Description, Sizes, Item Number, Brand, Tax Category, Tags, Decoration, Color</strong> (Sizes is comma-separated, e.g. &quot;S, M, L, XL&quot;
              or &quot;12 oz, 16 oz, 20 oz&quot;; Color is for non-apparel, e.g. &quot;Frosted&quot;; Item Number and Brand are optional). A header row is
              fine. Every row becomes a brand-new product.{" "}
              <button className="portal-link" onClick={downloadProductTemplate} type="button">
                Download the template
              </button>
              .
            </p>
            <textarea
              aria-label="Rows to import"
              className="portal-mono"
              onChange={(e) => {
                setImportText(e.target.value);
                setImportRows(null);
                setImportProblems([]);
              }}
              placeholder={DESIGNER_PRODUCT_TEMPLATE_HEADERS.join("\t")}
              rows={6}
              value={importText}
            />
            <input
              accept=".csv,.tsv,.txt,text/csv"
              aria-label="Choose a CSV file"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                void file.text().then((value) => {
                  setImportText(value);
                  checkImportRows(value);
                });
              }}
              type="file"
            />
            <div className="portal-row-actions" style={{ marginTop: 8 }}>
              <button className="portal-btn" onClick={() => checkImportRows(importText)} type="button">
                Check rows
              </button>
              <button
                className="portal-btn primary"
                disabled={!importRows?.length || importStatus === "saving"}
                onClick={() => void handleImport()}
                type="button"
              >
                Import
              </button>
            </div>
            {importProblems.length ? (
              <p className="portal-msg err" role="alert">
                {importProblems.slice(0, 4).join(" ")}
                {importProblems.length > 4 ? ` (${importProblems.length - 4} more)` : ""}
              </p>
            ) : null}
            {importRows ? (
              <p className="portal-msg ok">
                {importRows.length} {importRows.length === 1 ? "row" : "rows"} ready to import.
              </p>
            ) : null}
            {importError ? (
              <p className="portal-msg err" role="alert">
                {importError}
              </p>
            ) : null}
          </div>
        ) : null}
      </section>

      <section>
        <h2>Products <span className="portal-count">{products.length}</span></h2>
        <label className="portal-field">
          <span className="portal-sr">Search products</span>
          <input
            onChange={(e) => setProductQuery(e.target.value)}
            placeholder="Search by name or category…"
            type="search"
            value={productQuery}
          />
        </label>
        <div aria-label="Product" className="portal-picker-list" role="listbox">
          {filteredProducts.length ? (
            filteredProducts.map((p) => (
              <button
                aria-selected={p.id === product.id}
                className="portal-picker-row"
                key={p.id}
                onClick={() => selectProduct(p)}
                role="option"
                type="button"
              >
                <span>{p.name}</span>
                <span className="portal-muted small">
                  {[p.category, p.decoration, p.brand, p.itemNumber].filter(Boolean).join(" · ")}
                </span>
              </button>
            ))
          ) : (
            <p className="portal-picker-empty">No products match &quot;{productQuery}&quot;.</p>
          )}
        </div>
      </section>

      <section>
        <h2>Details</h2>
        <p className="portal-hint">
          These show to customers on <code>/product_design_tool</code>. Prices are set in{" "}
          <a className="portal-link" href="/portal/admin/designer-pricing">Designer Pricing</a>. The item number shows there with
          &quot;GM&quot; in front (e.g. &quot;{detailsDraft.itemNumber || "G500B"}&quot; becomes &quot;GM
          {detailsDraft.itemNumber || "G500B"}&quot;) -- it&apos;s stored and shown here exactly as you type it.
        </p>
        <div className="portal-row" style={{ alignItems: "flex-end", gap: 12, flexWrap: "wrap" }}>
          <label className="portal-field">
            Name
            <input
              onChange={(e) => setDetailsDraft((d) => ({ ...d, name: e.target.value }))}
              type="text"
              value={detailsDraft.name}
            />
          </label>
          <label className="portal-field">
            Item number
            <input
              onChange={(e) => setDetailsDraft((d) => ({ ...d, itemNumber: e.target.value }))}
              placeholder="e.g. G500B"
              type="text"
              value={detailsDraft.itemNumber}
            />
          </label>
          <label className="portal-field">
            Brand
            <input
              onChange={(e) => setDetailsDraft((d) => ({ ...d, brand: e.target.value }))}
              placeholder="e.g. Gildan"
              type="text"
              value={detailsDraft.brand}
            />
          </label>
          <DecorationField onChange={(decoration) => setDetailsDraft((d) => ({ ...d, decoration }))} value={detailsDraft.decoration} />
          <label className="portal-field">
            Tax category
            <select
              onChange={(e) => setDetailsDraft((d) => ({ ...d, taxCategory: e.target.value }))}
              value={detailsDraft.taxCategory}
            >
              <option value="">Needs review</option>
              {TAX_CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>{c.label}</option>
              ))}
            </select>
          </label>
          <button
            className="portal-btn primary"
            disabled={!detailsDirty || !detailsDraft.name.trim() || detailsSaveStatus === "saving"}
            onClick={() => void handleSaveDetails()}
            type="button"
          >
            Save
          </button>
        </div>
        {apparel ? (
          <>
            <TagPicker onChange={(tags) => setDetailsDraft((d) => ({ ...d, tags }))} value={detailsDraft.tags} />
            <SizeChecks onChange={(sizes) => setDetailsDraft((d) => ({ ...d, sizes: sizes.join(", ") }))} value={draftSizes} />
          </>
        ) : (
          <OptionsField onChange={(sizes) => setDetailsDraft((d) => ({ ...d, sizes }))} value={detailsDraft.sizes} />
        )}
        {detailsSaveStatus === "saved" && !detailsDirty ? <p className="portal-hint">Saved.</p> : null}
        {detailsError ? (
          <p className="portal-msg err" role="alert">
            {detailsError}
          </p>
        ) : null}
      </section>

      <section>
        <h2>Colors</h2>
        <p className="portal-hint">
          These are the colors customers can pick for {product.name.toLowerCase()}. Rename or recolor one, or add a
          new one below -- it&apos;ll need its own photos uploaded per side underneath. With only one color, customers
          see no color choice.
        </p>

        <div className="portal-photo-grid">
          {colors.map((c) => {
            const draft = draftFor(c);
            const catalogDefault = product.colors.find((cc) => cc.id === c.id);
            const isCatalogColor = !!catalogDefault;
            const isOverridden =
              isCatalogColor &&
              (c.name !== catalogDefault!.name || c.hex.toLowerCase() !== catalogDefault!.hex.toLowerCase());
            const dirty = draft.name !== c.name || draft.hex.toLowerCase() !== c.hex.toLowerCase();
            return (
              <div className="portal-photo-cell" key={c.id}>
                <div aria-hidden="true" className="portal-photo-swatch" style={{ background: draft.hex }} />
                <label className="portal-field">
                  Name
                  <input
                    onChange={(e) =>
                      setColorDrafts((prev) => ({ ...prev, [c.id]: { ...draft, name: e.target.value } }))
                    }
                    type="text"
                    value={draft.name}
                  />
                </label>
                <label className="portal-field">
                  Hex
                  <input
                    onChange={(e) =>
                      setColorDrafts((prev) => ({ ...prev, [c.id]: { ...draft, hex: e.target.value } }))
                    }
                    type="color"
                    value={/^#[0-9a-fA-F]{6}$/.test(draft.hex) ? draft.hex : "#888888"}
                  />
                </label>
                <div className="portal-row-actions">
                  <button
                    className="portal-btn small primary"
                    disabled={!dirty}
                    onClick={() => void handleSaveColor(c)}
                    type="button"
                  >
                    Save
                  </button>
                  <button
                    className="portal-btn small"
                    // A product always has at least one color.
                    disabled={isCatalogColor ? !isOverridden : colors.length <= 1}
                    onClick={() => void handleResetColor(c)}
                    type="button"
                  >
                    {isCatalogColor ? "Reset to default" : "Remove"}
                  </button>
                </div>
                {colorSaveStatus[c.id] === "saved" && !dirty ? <p className="portal-hint">Saved.</p> : null}
                {colorError[c.id] ? (
                  <p className="portal-msg err" role="alert">
                    {colorError[c.id]}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>

        <div className="portal-row" style={{ alignItems: "flex-end", gap: 12, marginTop: 12 }}>
          <label className="portal-field">
            New color name
            <input
              onChange={(e) => setNewColorName(e.target.value)}
              placeholder="e.g. Olive"
              type="text"
              value={newColorName}
            />
          </label>
          <label className="portal-field">
            Hex
            <input onChange={(e) => setNewColorHex(e.target.value)} type="color" value={newColorHex} />
          </label>
          <button
            className="portal-btn primary"
            disabled={!newColorName.trim() || addColorStatus === "saving"}
            onClick={() => void handleAddColor()}
            type="button"
          >
            Add color
          </button>
        </div>
        {addColorStatus === "error" ? (
          <p className="portal-msg err" role="alert">
            {addColorError}
          </p>
        ) : null}
      </section>

      {photoSides.map((side) => (
        <section key={side.id}>
          <h2>{side.label}</h2>
          <div className="portal-photo-grid">
            {colors.map((color) => {
              const key = uploadedPhotoKey(product.id, side, color.id);
              const url = images[key];
              const cellStatus = status[key] ?? "idle";
              return (
                <div className="portal-photo-cell" key={color.id}>
                  <div
                    aria-hidden="true"
                    className="portal-photo-swatch"
                    style={{ background: url ? `url(${url}) center/contain no-repeat` : color.hex }}
                  />
                  <div className="portal-photo-cell-body">
                    <p className="portal-photo-cell-name">{color.name}</p>
                    <p className="portal-hint">
                      {cellStatus === "uploading"
                        ? "Uploading…"
                        : url
                          ? "Real photo"
                          : "Placeholder (tinted)"}
                    </p>
                    {cellStatus === "error" ? (
                      <p className="portal-msg err" role="alert">
                        {errors[key]}
                      </p>
                    ) : null}
                  </div>
                  <div className="portal-photo-cell-actions">
                    <label className="portal-link small">
                      {url ? "Replace" : "Upload"}
                      <input
                        accept="image/jpeg,image/png,image/webp"
                        className="portal-sr"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleUpload(side.id, color.id, file);
                          e.target.value = "";
                        }}
                        type="file"
                      />
                    </label>
                    {url ? (
                      <button
                        className="portal-link small"
                        onClick={() => void handleRemove(side.id, color.id)}
                        type="button"
                      >
                        Remove
                      </button>
                    ) : null}
                  </div>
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
                {colors.map((c) => (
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
