"use client";

import {
  AlignHorizontalJustifyCenter,
  ArrowDownToLine,
  ArrowUpToLine,
  Bold,
  Check,
  Copy,
  ImageUp,
  Italic,
  Palette,
  Redo2,
  Shapes,
  Shirt,
  ShoppingCart,
  Trash2,
  Type,
  Undo2,
  ZoomIn,
} from "lucide-react";
import NextImage from "next/image";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  DEFAULT_PRODUCT_ID,
  PRODUCTS,
  UPCOMING_CATEGORIES,
  customerSku,
  getProduct,
  getSide,
  isDark,
  sidePhotoUrl,
  uploadedPhotoKey,
  type Product,
  type PrintArea,
  type ProductColor,
  type SideId,
  productSizes,
  sizeLabel as quantityLabel,
} from "@/lib/designer-catalog";
import { calculatePrice, isPriced, type PricingConfig, startingPrice } from "@/lib/designer-pricing";
import { cn } from "@/lib/utils";

import { AiLogoPanel } from "./AiLogoPanel";
import { AnyColor } from "./AnyColor";
import { BorderPicker } from "./BorderPicker";
import { ART, FONTS, INK_COLORS } from "./art";
import { addToCart, useCart } from "./cart-store";
import { CartModal } from "./CartModal";
import { FontPicker } from "./FontPicker";
import { ImageTools, originalOf } from "./ImageTools";
import { TextEffects } from "./TextEffects";
import { inkColors } from "./image-edit";
import { keepUpload } from "./keep-upload";
import { slimDesign } from "./slim-design";
import { drawSide, renderCloseUp, uploadProofs } from "./render-proof";
import { SectionToggle } from "./SectionToggle";
import { useFileDrop } from "./use-file-drop";
import { ShippingIncluded } from "./ShippingIncluded";
import {
  UNIT_WIDTH,
  countInkColors,
  detectSideColors,
  mapEl,
  newId,
  setSide,
  useDesign,
  type Design,
  type DesignEl,
  type Transform,
} from "./design-state";
import { Stage } from "./Stage";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

let fitTextCanvas: HTMLCanvasElement | null = null;

/** Shrinks el's font-size (down to a floor of minPx) so its text fits on one line instead of letting `truncate` ellipsize it -- e.g. a long product name like "Gildan Heavy Cotton 100% Cotton T-Shirt". */
function shrinkToFit(el: HTMLElement, minPx: number) {
  el.style.fontSize = "";
  el.style.whiteSpace = "nowrap";
  const computed = getComputedStyle(el);
  const maxPx = parseFloat(computed.fontSize);
  const canvas = (fitTextCanvas ??= document.createElement("canvas"));
  const ctx = canvas.getContext("2d");
  if (!ctx || !maxPx) return;
  ctx.font = `${computed.fontWeight} ${maxPx}px ${computed.fontFamily}`;
  const textWidth = ctx.measureText(el.textContent ?? "").width;
  if (textWidth > el.clientWidth && textWidth > 0) {
    const fitted = Math.floor(maxPx * (el.clientWidth / textWidth));
    el.style.fontSize = `${Math.max(minPx, fitted)}px`;
    // Too long to stay readable on one line, as on a phone: let it wrap instead.
    if (fitted < minPx) el.style.whiteSpace = "normal";
  }
}

function ArtDropBox({ dragging, onChoose }: { dragging: boolean; onChoose: () => void }) {
  return (
    <button
      type="button"
      onClick={onChoose}
      className={cn(
        "flex w-full flex-col items-center gap-2 rounded-lg border-2 border-dashed px-4 py-8 text-center transition-colors hover:border-primary",
        dragging ? "border-primary bg-primary/10" : "border-border bg-stage",
      )}
      data-testid="art-drop"
    >
      <ImageUp className="h-7 w-7 text-primary" />
      <span className="text-sm font-semibold">
        {/* Phones can't drag files, so they're only asked to choose one. */}
        <span className="hidden lg:inline">Drag your art here, or </span>
        <span className="lg:hidden">Choose your art</span>
        <span className="hidden lg:inline">choose a file</span>
      </span>
      <span className="text-xs text-muted-foreground">PNG, JPG or SVG, up to 10 MB</span>
    </button>
  );
}

function blankSides(product: Product): Record<SideId, DesignEl[]> {
  return Object.fromEntries(product.sides.map((s) => [s.id, []])) as unknown as Record<
    SideId,
    DesignEl[]
  >;
}

function fitToSide(els: DesignEl[], product: Product, side: SideId): DesignEl[] {
  const area = getSide(product, side).printArea;
  const height = (UNIT_WIDTH * area.height) / area.width;
  return els.map((el) => ({ ...el, y: Math.min(Math.max(el.y, height * 0.15), height * 0.85) }));
}

function Swatches({
  colors,
  value,
  onPick,
  label,
  compact = false,
  first,
}: {
  /** Extra buttons ahead of the colors. */
  first?: ReactNode;
  /** Smaller circles on desktop, for long lists. */
  compact?: boolean;
  colors: { hex: string; name: string }[];
  value: string;
  onPick: (hex: string) => void;
  label: string;
}) {
  return (
    <div className={cn("flex flex-wrap", compact ? "gap-1.5" : "gap-2")} role="group" aria-label={label}>
      {first}
      {colors.map((c) => {
        const active = c.hex.toLowerCase() === value.toLowerCase();
        return (
          <div key={c.hex + c.name} className="group/swatch relative">
            <button
              type="button"
              aria-label={c.name}
              aria-pressed={active}
              onClick={() => onPick(c.hex)}
              className={cn(
                "flex h-8 w-8 items-center justify-center rounded-full border border-border shadow-xs transition-transform hover:scale-110",
                compact && "lg:h-7 lg:w-7",
                active && "ring-2 ring-primary ring-offset-2 ring-offset-card",
              )}
              // The usual border is too faint to show where a white circle is.
              style={{ backgroundColor: c.hex, borderColor: c.hex === "#ffffff" ? "#c3cad6" : undefined }}
            >
              {active && (
                <Check className="h-4 w-4" style={{ color: isDark(c.hex) ? "#fff" : "#111" }} />
              )}
            </button>
            <div
              role="tooltip"
              className="pointer-events-none absolute -top-2 left-1/2 z-20 flex -translate-x-1/2 -translate-y-full scale-90 items-center gap-1.5 whitespace-nowrap rounded-full bg-foreground py-1 pl-1.5 pr-2.5 text-xs font-medium text-background opacity-0 shadow-md transition-all duration-150 group-hover/swatch:scale-100 group-hover/swatch:opacity-100"
            >
              <span
                className="h-3.5 w-3.5 shrink-0 rounded-full border border-background/30"
                style={{ backgroundColor: c.hex }}
              />
              {c.name}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * The product-picker thumbnail. Same fallback chain as Stage: a staff-
 * uploaded photo (set at /portal/admin/designer-products) for this
 * product's first color, then the naming-convention guess, then the
 * generic tinted outline.
 */
function ProductThumb({
  product,
  colorId,
  imageOverrides,
}: {
  product: Product;
  colorId: string;
  imageOverrides: Record<string, string>;
}) {
  const side = product.sides[0];
  const overrideKey = uploadedPhotoKey(product.id, side, colorId);
  const guessedUrl = sidePhotoUrl(side, colorId);
  const candidates = [imageOverrides[overrideKey], guessedUrl, side.image].filter(
    (src, i, arr): src is string => Boolean(src) && arr.indexOf(src) === i,
  );
  const [attempt, setAttempt] = useState(0);
  useEffect(() => setAttempt(0), [overrideKey, imageOverrides]);
  return (
    <div className="relative aspect-square w-full">
      <NextImage
        src={candidates[Math.min(attempt, candidates.length - 1)]}
        alt=""
        fill
        sizes="(max-width: 640px) 40vw, 180px"
        className="object-contain"
        onError={() => setAttempt((a) => Math.min(a + 1, candidates.length - 1))}
      />
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-card p-4 shadow-xs">
      <h2 className="mb-3 font-display text-sm font-bold uppercase tracking-wider text-muted-foreground">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function Designer({
  products,
  initialPricing,
  initialProductImages,
  initialPrintAreaOverrides,
  colorOverrides,
  initialProductId,
  initialSaved,
}: {
  /** The full catalog -- built-in products plus any staff have added -- so the product picker and every lookup below see all of them. */
  products: Product[];
  initialPricing: PricingConfig;
  /** Thumbnail photos for the picker (one per product) plus the starting product's full set -- more arrive as the shopper opens other products; see the fetch effect below. Keyed by uploadedPhotoKey; see Stage. */
  initialProductImages: Record<string, string>;
  /** The starting product's print-area overrides, keyed by `${productId}:${sideId}` -- other products' arrive lazily the same way as initialProductImages. */
  initialPrintAreaOverrides: Record<string, PrintArea>;
  /** Staff-set color lists, keyed by productId; falls back to the catalog default list. */
  colorOverrides: Record<string, ProductColor[]>;
  /** Which product to start the designer on (e.g. /product_design_tool/[productId], after a shopper picks a card from the catalog). Ignored when initialSaved is set; falls back to DEFAULT_PRODUCT_ID if omitted or unknown. Also used to default the side panel to the Text tab instead of Product, since arriving this way means a product's already been picked -- the Product tab stays available for switching, just isn't what opens first. */
  initialProductId?: string;
  /** When opened via a saved-design link (/design/[token]), the version to resume from. */
  initialSaved?: {
    token: string;
    design: Design;
    quantities: Record<string, number>;
    rushId: string | null;
    email: string;
    name: string;
  };
}) {
  const startingProduct =
    products.find((p) => p.id === (initialProductId ?? DEFAULT_PRODUCT_ID)) ?? getProduct(PRODUCTS, DEFAULT_PRODUCT_ID);
  const { design, commit, replace, undo, redo, canUndo, canRedo } = useDesign(
    initialSaved?.design ?? {
      productId: startingProduct.id,
      colorId: (colorOverrides[startingProduct.id] ?? startingProduct.colors)[0]?.id ?? "white",
      sides: blankSides(startingProduct),
    },
  );
  const [pickedSide, setSideId] = useState<SideId>("front");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState(initialProductId ? "text" : "product");
  const [toolsOpen, setToolsOpen] = useState(true);
  const [draftText, setDraftText] = useState("");
  const [draftFont, setDraftFont] = useState(FONTS[0]);
  const [quantities, setQuantities] = useState<Record<string, number>>(
    initialSaved?.quantities ?? { S: 2, M: 4, L: 4, XL: 2 },
  );
  const [rushId, setRushId] = useState<string | null>(initialSaved?.rushId ?? null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cart = useCart();
  const [cartOpen, setCartOpen] = useState(false);
  const productNameRef = useRef<HTMLHeadingElement>(null);

  const [productQuery, setProductQuery] = useState("");
  const [productCategory, setProductCategory] = useState("all");
  const [visibleProductCount, setVisibleProductCount] = useState(20);
  const productCategories = useMemo(
    () => Array.from(new Set(products.map((p) => p.category))).sort(),
    [products],
  );
  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (productCategory !== "all" && p.category !== productCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.brand ?? "").toLowerCase().includes(q) ||
        (p.itemNumber ?? "").toLowerCase().includes(q) ||
        (p.tags ?? []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [products, productQuery, productCategory]);
  // Reset how many are shown whenever the filter actually narrows/widens the list, not on every render.
  useEffect(() => setVisibleProductCount(20), [productQuery, productCategory]);
  const visibleProducts = filteredProducts.slice(0, visibleProductCount);

  // productImages/printAreaOverrides start out scoped to the picker's thumbnails
  // plus the starting product; every other product's full set (every side and
  // color, not just the thumbnail) is fetched the first time it's opened, so a
  // shopper paging through hundreds of products never pulls more than they look
  // at. fetchedProductIds tracks which products are already fully loaded (vs.
  // just thumbnail-only) so we don't re-fetch on every click.
  const [productImages, setProductImages] = useState(initialProductImages);
  const [printAreaOverrides, setPrintAreaOverrides] = useState(initialPrintAreaOverrides);
  const fetchedProductIds = useRef(new Set<string>([initialSaved?.design.productId ?? startingProduct.id]));
  useEffect(() => {
    const id = design.productId;
    if (fetchedProductIds.current.has(id)) return;
    fetchedProductIds.current.add(id);
    fetch(`/api/designer-products/${id}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((detail: { images: Record<string, string>; printAreas: Record<string, PrintArea> } | null) => {
        if (!detail) return;
        setProductImages((prev) => ({ ...prev, ...detail.images }));
        setPrintAreaOverrides((prev) => ({ ...prev, ...detail.printAreas }));
      })
      .catch(() => {});
  }, [design.productId]);

  const [addingToCart, setAddingToCart] = useState(false);
  const [closeUp, setCloseUp] = useState("");
  const [savedToken, setSavedToken] = useState<string | null>(initialSaved?.token ?? null);
  const [saveEmail, setSaveEmail] = useState(initialSaved?.email ?? "");
  const [saveName, setSaveName] = useState(initialSaved?.name ?? "");
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [saveError, setSaveError] = useState("");
  const [saveEmailed, setSaveEmailed] = useState(false);
  const [savedLink, setSavedLink] = useState<string | null>(null);

  // Set once we're mounted in the browser (so it reflects the real host), not during SSR.
  useEffect(() => {
    if (initialSaved) setSavedLink(`${window.location.origin}/design/${initialSaved.token}`);
  }, [initialSaved]);

  const pricing = initialPricing;
  const effectiveRushId = rushId ?? pricing.rushOptions[0]?.id ?? "standard";

  function colorsFor(p: Product): ProductColor[] {
    return colorOverrides[p.id] ?? p.colors;
  }

  const product = getProduct(products, design.productId);
  // Not every product has every side, so switching from a shirt's sleeve to a cup goes back to the front.
  const side = product.sides.some((s) => s.id === pickedSide) ? pickedSide : product.sides[0].id;
  const colors = colorsFor(product);
  const color = colors.find((c) => c.id === design.colorId) ??
    colors[0] ?? { id: "white", name: "White", hex: "#ffffff" };
  useLayoutEffect(() => {
    const el = productNameRef.current;
    if (!el) return;
    shrinkToFit(el, 14);
    const ro = new ResizeObserver(() => shrinkToFit(el, 14));
    ro.observe(el);
    return () => ro.disconnect();
  }, [product.name]);
  const catalogSide = getSide(product, side);
  const printAreaOverride = printAreaOverrides[`${product.id}:${catalogSide.id}`];
  const productSide = printAreaOverride ? { ...catalogSide, printArea: printAreaOverride } : catalogSide;
  const elements = design.sides[side] ?? [];
  const selected = elements.find((el) => el.id === selectedId) ?? null;
  const unitHeight = (UNIT_WIDTH * productSide.printArea.height) / productSide.printArea.width;
  const defaultInk = isDark(color.hex) ? "#ffffff" : "#000000";

  // Keep a proof of what's being designed, once it has sat still for a moment. A
  // design that was only opened (nothing changed) isn't filed again.
  const openedDesign = useRef(design);
  useEffect(() => {
    if (design === openedDesign.current || !product.sides.some((s) => design.sides[s.id]?.length)) return;
    const timer = setTimeout(
      () => void uploadProofs({ product, color, design, imageOverrides: productImages, printAreaOverrides }, "draft", ""),
      6000,
    );
    return () => clearTimeout(timer);
    // `product` and `color` follow from `design`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design, productImages, printAreaOverrides]);

  const priced = isPriced(pricing, product);
  // Only sizes this product comes in count, so switching from a shirt to a one-size hat doesn't carry S-XL along.
  const ordered = useMemo(
    () => Object.fromEntries(productSizes(product).map((s) => [s, quantities[s] ?? 0])),
    [product, quantities],
  );
  const price = useMemo(
    () =>
      calculatePrice(pricing, {
        productId: design.productId,
        quantities: ordered,
        sideColors: product.sides.map((s) => countInkColors(design.sides[s.id] ?? [], pricing.maxColors)),
        decoration: product.decoration,
        rushId: effectiveRushId,
      }),
    [design, ordered, product, pricing, effectiveRushId],
  );

  const sideColorInfo = useMemo(
    () =>
      product.sides.map((s) => ({
        sideId: s.id,
        label: s.label,
        ...detectSideColors(design.sides[s.id] ?? []),
      })),
    [design, product],
  );

  const [imagePalettes, setImagePalettes] = useState<Record<string, string[]>>({});
  useEffect(() => {
    const srcs = new Set(sideColorInfo.flatMap((s) => s.imageSrcs));
    for (const src of srcs) {
      if (src in imagePalettes) continue;
      inkColors(src)
        .catch(() => [])
        .then((colors) => {
          setImagePalettes((prev) => (src in prev ? prev : { ...prev, [src]: colors }));
        });
    }
    // imagePalettes deliberately omitted: it only grows, keyed by src, and including it here
    // would re-run this effect every time a palette resolves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sideColorInfo]);

  function addEl(el: DesignEl) {
    commit((d) => setSide(d, side, [...d.sides[side], el]));
    setSelectedId(el.id);
  }

  function updateSelected(fn: (el: DesignEl) => DesignEl, step = true) {
    if (!selected) return;
    const id = selected.id;
    (step ? commit : replace)((d) => mapEl(d, side, id, fn));
  }

  function removeSelected() {
    if (!selected) return;
    const id = selected.id;
    commit((d) =>
      setSide(
        d,
        side,
        d.sides[side].filter((el) => el.id !== id),
      ),
    );
    setSelectedId(null);
  }

  function duplicateSelected() {
    if (!selected) return;
    addEl({ ...selected, id: newId(), x: selected.x + 40, y: selected.y + 40 });
  }

  function reorder(toFront: boolean) {
    if (!selected) return;
    const id = selected.id;
    commit((d) => {
      const rest = d.sides[side].filter((el) => el.id !== id);
      const el = d.sides[side].find((e) => e.id === id);
      if (!el) return d;
      return setSide(d, side, toFront ? [...rest, el] : [el, ...rest]);
    });
  }

  function handleTransform(id: string, patch: Transform, first: boolean) {
    (first ? commit : replace)((d) => mapEl(d, side, id, (el) => ({ ...el, ...patch })));
  }

  function addText() {
    const text = draftText.trim();
    if (!text) return;
    addEl({
      id: newId(),
      type: "text",
      text,
      font: draftFont,
      color: defaultInk,
      bold: false,
      italic: false,
      x: UNIT_WIDTH / 2,
      y: unitHeight * 0.3,
      rotation: 0,
      size: 150,
    });
    setDraftText("");
  }

  function addArt(art: string) {
    addEl({
      id: newId(),
      type: "art",
      art,
      color: defaultInk,
      x: UNIT_WIDTH / 2,
      y: unitHeight / 2,
      rotation: 0,
      size: 380,
    });
  }

  // AI logos are square and stay as a stored address, which keeps the cart and saved designs small.
  function addAiLogo(src: string, name: string, replaces: string[] = []) {
    // A changed version takes the place of the one it came from, keeping its spot and size.
    const old = elements.find((el) => el.type === "image" && replaces.includes(originalOf(el.src)));
    if (old) {
      commit((d) => mapEl(d, side, old.id, (el) => ({ ...el, src, name })));
      setSelectedId(old.id);
      return;
    }
    addEl({ id: newId(), type: "image", src, name, aspect: 1, x: UNIT_WIDTH / 2, y: unitHeight / 2, rotation: 0, size: 600 });
  }

  function handleUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) addImageFile(file);
  }

  /** Puts the shopper's own picture on the side they're looking at, whether they picked it or dragged it in. */
  function addImageFile(file: File) {
    if (!file.type.startsWith("image/")) {
      toast.error("That file isn't an image. Try a PNG, JPG or SVG.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("That image is over 10 MB. Try a smaller one.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const src = String(reader.result);
      const img = new Image();
      img.onload = () => {
        void keepUpload(file);
        addEl({
          id: newId(),
          type: "image",
          src,
          name: file.name,
          aspect: img.naturalWidth / img.naturalHeight || 1,
          x: UNIT_WIDTH / 2,
          y: unitHeight / 2,
          rotation: 0,
          size: 600,
        });
      };
      img.onerror = () => toast.error("We couldn't read that image. Try another file.");
      img.src = src;
    };
    reader.readAsDataURL(file);
  }

  const draggingFile = useFileDrop((files) => files.slice(0, 5).forEach(addImageFile), toolsOpen && tab === "upload");

  async function handleSaveDesign() {
    if (!saveEmail.trim()) {
      setSaveStatus("error");
      setSaveError("Enter your email so we can send you the link back to this.");
      return;
    }
    setSaveStatus("saving");
    setSaveError("");
    try {
      const response = await fetch("/api/designer-saved-designs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: savedToken,
          email: saveEmail,
          name: saveName,
          productId: product.id,
          colorId: color.id,
          design: await slimDesign(design),
          quantities: ordered,
          rushId: effectiveRushId,
          priceCents: priced ? Math.round(price.total * 100) : 0,
        }),
      });
      const data = (await response.json()) as {
        ok: boolean;
        token?: string;
        link?: string;
        emailed?: boolean;
        error?: string;
      };
      if (!data.ok || !data.token || !data.link) throw new Error(data.error || "Couldn't save that.");
      setSavedToken(data.token);
      setSavedLink(data.link);
      setSaveEmailed(data.emailed ?? false);
      setSaveStatus("saved");
      void uploadProofs({ product, color, design, imageOverrides: productImages, printAreaOverrides }, "saved", crypto.randomUUID(), saveEmail);
    } catch (err) {
      setSaveStatus("error");
      setSaveError(err instanceof Error ? err.message : "Couldn't save that. Try again.");
    }
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const typing = target?.closest("input, textarea, [contenteditable], [role=combobox]");
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !typing) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      // Sliders use the arrow keys themselves; without this they would nudge the item too.
      if (typing || !selectedId || (e.key.startsWith("Arrow") && target?.closest("[role=slider]"))) return;
      const id = selectedId;
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        commit((d) =>
          setSide(
            d,
            side,
            d.sides[side].filter((el) => el.id !== id),
          ),
        );
        setSelectedId(null);
      } else if (e.key.startsWith("Arrow")) {
        e.preventDefault();
        const step = e.shiftKey ? 50 : 10;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        commit((d) => mapEl(d, side, id, (el) => ({ ...el, x: el.x + dx, y: el.y + dy })));
      } else if (e.key === "Escape") {
        setSelectedId(null);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId, side, commit, undo, redo]);

  const sizeLabel = selected?.type === "text" ? "Text size" : "Size";
  const inkName =
    selected && selected.type !== "image"
      ? INK_COLORS.find((c) => c.hex === selected.color.toLowerCase())?.name
      : undefined;

  /** Selects something on the product. Text brings up its editor where the text was typed. */
  function selectEl(id: string | null) {
    // A text box emptied while editing would stay on the product unseen, and be priced.
    if (selected?.type === "text" && !selected.text.trim() && id !== selected.id) {
      const blank = selected.id;
      commit((d) => setSide(d, side, d.sides[side].filter((el) => el.id !== blank)));
    }
    setSelectedId(id);
    const type = elements.find((el) => el.id === id)?.type;
    // Text and clip art are edited where they were added.
    if (type === "text" || type === "art") {
      setTab(type);
      setToolsOpen(true);
    }
  }

  /** The side being worked on, as a picture to take colors from. */
  const snapshot = () => drawSide({ product, color, design, imageOverrides: productImages, printAreaOverrides }, productSide, elements);

  const editControls = selected ? (
        <div className="space-y-4">
          {selected.type === "text" && (
            <>
              <Textarea
                aria-label="Text"
                rows={2}
                maxLength={200}
                value={selected.text}
                onChange={(e) =>
                  updateSelected((el) =>
                    el.type === "text" ? { ...el, text: e.target.value } : el,
                  )
                }
              />
              <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-2">
                <FontPicker
                  value={selected.font}
                  onChange={(font) =>
                    updateSelected((el) => (el.type === "text" ? { ...el, font } : el))
                  }
                />
                <Button
                  variant={selected.bold ? "default" : "outline"}
                  size="icon"
                  aria-label="Bold"
                  aria-pressed={selected.bold}
                  onClick={() =>
                    updateSelected((el) =>
                      el.type === "text" ? { ...el, bold: !el.bold } : el,
                    )
                  }
                >
                  <Bold />
                </Button>
                <Button
                  variant={selected.italic ? "default" : "outline"}
                  size="icon"
                  aria-label="Italic"
                  aria-pressed={selected.italic}
                  onClick={() =>
                    updateSelected((el) =>
                      el.type === "text" ? { ...el, italic: !el.italic } : el,
                    )
                  }
                >
                  <Italic />
                </Button>
              </div>
            </>
          )}

          {selected.type === "image" && (
            <ImageTools
              key={selected.id}
              el={selected}
              onChange={(fn) => updateSelected((el) => (el.type === "image" ? fn(el) : el))}
              snapshot={snapshot}
            />
          )}

          {selected.type !== "image" && (
            <div className="space-y-2">
              <Label>
                Color
                {` · ${inkName ?? selected.color.toUpperCase()}`}
              </Label>
              <AnyColor
                key={selected.id}
                buttonClass="h-8 w-8 lg:h-7 lg:w-7"
                value={selected.color.toLowerCase()}
                snapshot={snapshot}
                onPick={(hex) => updateSelected((el) => (el.type === "image" ? el : { ...el, color: hex }))}
              >
                {(first) => (
                  <Swatches
                    compact
                    first={first}
                    label="Ink color"
                    colors={INK_COLORS}
                    value={selected.color}
                    onPick={(hex) => updateSelected((el) => (el.type === "image" ? el : { ...el, color: hex }))}
                  />
                )}
              </AnyColor>
            </div>
          )}

          {selected.type === "art" && (
            <BorderPicker
              key={selected.id}
              border={selected.border ?? null}
              snapshot={snapshot}
              onChange={(border) => updateSelected((el) => (el.type === "art" ? { ...el, border } : el))}
            />
          )}

          {selected.type === "text" && (
            <TextEffects
              key={selected.id}
              el={selected}
              snapshot={snapshot}
              onChange={(patch, step) => updateSelected((el) => (el.type === "text" ? { ...el, ...patch } : el), step)}
            />
          )}

          <div className="space-y-2">
            <Label>{sizeLabel}</Label>
            <Slider
              aria-label={sizeLabel}
              min={24}
              max={selected.type === "text" ? 500 : 1200}
              step={2}
              value={[Math.round(selected.size)]}
              onValueChange={([v]) =>
                v !== undefined && updateSelected((el) => ({ ...el, size: v }), false)
              }
            />
          </div>
          <div className="space-y-2">
            <Label>Rotation · {Math.round(selected.rotation)}°</Label>
            <Slider
              aria-label="Rotation"
              min={0}
              max={359}
              step={1}
              value={[Math.round(selected.rotation)]}
              onValueChange={([v]) =>
                v !== undefined && updateSelected((el) => ({ ...el, rotation: v }), false)
              }
            />
          </div>

          <div className="grid grid-cols-5 gap-1.5">
            <Button
              variant="outline"
              size="icon"
              className="w-full"
              aria-label="Center"
              title="Center"
              onClick={() => updateSelected((el) => ({ ...el, x: UNIT_WIDTH / 2 }))}
            >
              <AlignHorizontalJustifyCenter />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="w-full"
              aria-label="Bring to front"
              title="Bring to front"
              onClick={() => reorder(true)}
            >
              <ArrowUpToLine />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="w-full"
              aria-label="Send to back"
              title="Send to back"
              onClick={() => reorder(false)}
            >
              <ArrowDownToLine />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="w-full"
              aria-label="Duplicate"
              title="Duplicate"
              onClick={duplicateSelected}
            >
              <Copy />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="w-full text-destructive"
              aria-label="Delete"
              title="Delete"
              onClick={removeSelected}
            >
              <Trash2 />
            </Button>
          </div>
        </div>
  ) : null;

  async function showCloseUp() {
    const image = await renderCloseUp({ product, color, design, imageOverrides: productImages, printAreaOverrides }, productSide).catch(() => null);
    if (image) setCloseUp(image);
    else toast.error("Couldn't draw the close-up. Try again.");
  }

  async function handleAddToCart() {
    if (price.quantity < 1) {
      toast.error("Enter a quantity before adding to cart.");
      return;
    }
    setAddingToCart(true);
    let slim: typeof design;
    try {
      slim = await slimDesign(design);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't add that to your cart. Try again.");
      return;
    } finally {
      setAddingToCart(false);
    }
    const proofKey = crypto.randomUUID();
    void uploadProofs({ product, color, design, imageOverrides: productImages, printAreaOverrides }, "cart", proofKey);
    addToCart({
      proofKey,
      productId: product.id,
      productName: product.name,
      colorId: color.id,
      colorName: color.name,
      colorHex: color.hex,
      design: slim,
      quantities: ordered,
      rushId: effectiveRushId,
      totalCents: Math.round(price.total * 100),
    });
    toast.success(`Added to cart — ${money.format(price.total)}`);
    setCartOpen(true);
  }

  return (
    <div className="gm-designer-scope mx-auto w-full max-w-[1180px] px-4 py-8 sm:px-6 lg:w-[min(calc(100%_-_192px),1180px)] lg:px-6">
      <div className="flex flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-sm">
        <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-border bg-card px-5 py-3.5">
          <span className="font-display text-sm font-bold uppercase tracking-wider text-muted-foreground">
            Design Your Own
          </span>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm" className="gap-1.5" onClick={() => setCartOpen(true)}>
              <ShoppingCart className="h-4 w-4" />
              Cart{cart.length > 0 ? ` (${cart.length})` : ""}
            </Button>
            <Button variant="ghost" size="icon" aria-label="Undo" disabled={!canUndo} onClick={undo}>
              <Undo2 />
            </Button>
            <Button variant="ghost" size="icon" aria-label="Redo" disabled={!canRedo} onClick={redo}>
              <Redo2 />
            </Button>
          </div>
        </header>

        <main className="grid flex-1 grid-cols-[minmax(0,1fr)] content-start gap-5 p-3 sm:p-5 lg:grid-cols-[300px_minmax(0,1fr)_300px] lg:items-start">
        {/* Tools */}
        <aside className="order-2 lg:order-1">
          <AiLogoPanel onUse={addAiLogo} />
          <input ref={fileRef} type="file" accept="image/*" className="sr-only" aria-label="Upload an image" onChange={handleUpload} />
          <section className="rounded-xl border border-border bg-card p-3 shadow-xs">
            <SectionToggle
              icon={<Palette className="h-4 w-4 text-primary" />}
              title="Customize"
              open={toolsOpen}
              onToggle={() => setToolsOpen(!toolsOpen)}
            />
            <Tabs
              value={tab}
              onValueChange={setTab}
              className="mt-2"
              hidden={!toolsOpen}
            >
              <TabsList className="grid w-full grid-cols-4">
                <TabsTrigger className="px-1 text-xs" value="product">
                  <Shirt className="mr-0.5 h-3 w-3 shrink-0" />
                  Product
                </TabsTrigger>
                <TabsTrigger className="px-1 text-xs" value="text">
                  <Type className="mr-0.5 h-3 w-3 shrink-0" />
                  Text
                </TabsTrigger>
                <TabsTrigger className="px-1 text-xs" value="art">
                  <Shapes className="mr-0.5 h-3 w-3 shrink-0" />
                  Art
                </TabsTrigger>
                <TabsTrigger className="px-1 text-xs" value="upload">
                  <ImageUp className="mr-0.5 h-3 w-3 shrink-0" />
                  Upload
                </TabsTrigger>
              </TabsList>

              <TabsContent value="product" className="mt-4 space-y-4">
                <div className="space-y-2">
                  <Input
                    type="search"
                    placeholder="Search products…"
                    aria-label="Search products"
                    value={productQuery}
                    onChange={(e) => setProductQuery(e.target.value)}
                  />
                  {productCategories.length > 1 ? (
                    <Select value={productCategory} onValueChange={setProductCategory}>
                      <SelectTrigger aria-label="Category" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All categories</SelectItem>
                        {productCategories.map((c) => (
                          <SelectItem key={c} value={c}>
                            {c}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : null}
                </div>
                {filteredProducts.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No products match &ldquo;{productQuery}&rdquo;.</p>
                ) : null}
                <div className="grid grid-cols-2 gap-2.5">
                  {visibleProducts.map((p) => {
                    const active = p.id === design.productId;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          if (active) return;
                          // Keep artwork inside the new product's print areas, which differ in height.
                          // A side the new product doesn't have (or the old one didn't) just starts blank.
                          commit((d) => ({
                            productId: p.id,
                            colorId:
                              colorsFor(p).find((c) => c.id === d.colorId)?.id ?? colorsFor(p)[0]?.id ?? "white",
                            sides: Object.fromEntries(
                              p.sides.map((s) => [s.id, fitToSide(d.sides[s.id] ?? [], p, s.id)]),
                            ) as unknown as Record<SideId, DesignEl[]>,
                          }));
                          setSelectedId(null);
                        }}
                        className={cn(
                          "rounded-lg border bg-stage p-2 text-left transition-colors hover:border-primary",
                          active ? "border-primary ring-2 ring-primary/25" : "border-border",
                        )}
                      >
                        <ProductThumb
                          product={p}
                          colorId={colorsFor(p)[0]?.id ?? "white"}
                          imageOverrides={productImages}
                        />
                        <div className="mt-1.5 text-sm font-semibold leading-tight">{p.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {isPriced(pricing, p) ? `from ${money.format(startingPrice(pricing, p))}` : "Coming soon"}
                        </div>
                        {p.brand || p.itemNumber ? (
                          <div className="text-xs text-muted-foreground">
                            {[p.brand, customerSku(p.itemNumber)].filter(Boolean).join(" · ")}
                          </div>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
                {filteredProducts.length > visibleProducts.length ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full"
                    onClick={() => setVisibleProductCount((n) => n + 20)}
                  >
                    Show more ({filteredProducts.length - visibleProducts.length} more)
                  </Button>
                ) : null}
                <div>
                  <div className="mb-2 text-xs font-medium text-muted-foreground">Coming soon</div>
                  <div className="flex flex-wrap gap-1.5">
                    {UPCOMING_CATEGORIES.map((c) => (
                      <span
                        key={c}
                        className="rounded-full border border-dashed border-border px-2.5 py-1 text-xs text-muted-foreground"
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="text" className="mt-4 space-y-3">
                {selected?.type === "text" ? (
                  <>
                    <p className="text-sm font-medium">Edit text</p>
                    {editControls}
                    <Button className="w-full" onClick={() => selectEl(null)}>
                      Done, add new text
                    </Button>
                  </>
                ) : (
                  <>
                  <Label htmlFor="new-text">Add text</Label>
                  <Textarea
                    id="new-text"
                    rows={3}
                    maxLength={200}
                    placeholder="Team name, slogan, date…"
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                  />
                  <FontPicker value={draftFont} onChange={setDraftFont} className="w-full" />
                  <Button className="w-full" disabled={!draftText.trim()} onClick={addText}>
                    Add to design
                  </Button>
                  <p className="text-xs text-muted-foreground">
                    Tap any text on the product to edit it here.
                  </p>
                  </>
                )}
              </TabsContent>

              <TabsContent value="art" className="mt-4 space-y-3">
                <div className="grid grid-cols-6 gap-1.5">
                  {ART.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      aria-label={`Add ${a.label}`}
                      title={a.label}
                      onClick={() => addArt(a.id)}
                      className="flex aspect-square items-center justify-center rounded-lg border border-border bg-stage transition-colors hover:border-primary hover:text-primary"
                    >
                      <a.icon className="h-5 w-5" />
                    </button>
                  ))}
                </div>
                {selected?.type === "art" ? (
                  <>
                    <p className="text-sm font-medium">Edit art</p>
                    {editControls}
                    <Button className="w-full" onClick={() => selectEl(null)}>
                      Done
                    </Button>
                  </>
                ) : null}
              </TabsContent>

              <TabsContent value="upload" className="mt-4 space-y-3">
                <ArtDropBox dragging={draggingFile} onChoose={() => fileRef.current?.click()} />
              </TabsContent>
            </Tabs>
          </section>
        </aside>

        {/* Canvas */}
        <section className="relative order-1 rounded-xl border border-border bg-stage p-3 shadow-xs sm:p-5 lg:order-2">
          <div className="mb-3 pr-24 sm:pr-28">
            <h1 ref={productNameRef} className="break-words font-display text-lg font-bold leading-snug">{product.name}</h1>
            <p className="text-sm text-muted-foreground">{color.name}</p>
            {product.brand ? <p className="text-xs text-muted-foreground">{product.brand}</p> : null}
            <p className="text-xs font-semibold text-primary">{product.decoration ?? "Printed"}</p>
          </div>

          <div
            className="absolute right-3 top-3 z-10 flex w-16 flex-col gap-0.5 sm:right-5 sm:top-5 sm:w-20"
            role="group"
            aria-label="Product side"
          >
            {product.sides.map((s) => {
              const colorCount = countInkColors(design.sides[s.id] ?? [], pricing.maxColors);
              const active = s.id === side;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setSideId(s.id);
                    setSelectedId(null);
                  }}
                  className={cn(
                    "rounded-md px-1.5 py-1 text-left text-[10px] font-semibold leading-tight transition-colors duration-200 ease-out",
                    active
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "bg-card text-muted-foreground shadow-xs hover:bg-muted hover:text-foreground",
                  )}
                >
                  <span className="block">{s.label}</span>
                  {active && (
                    <span className="block truncate text-[9px] font-normal opacity-80">
                      {colorCount === 0 ? "Blank" : `${colorCount} ${colorCount === 1 ? "color" : "colors"}`}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <Stage
            productId={product.id}
            side={productSide}
            productName={product.name}
            colorId={color.id}
            colorHex={color.hex}
            decoration={product.decoration}
            imageOverrides={productImages}
            elements={elements}
            selectedId={selectedId}
            onSelect={selectEl}
            onTransform={handleTransform}
            onDelete={removeSelected}
            priority
          />
          {draggingFile ? (
            <div
              className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-xl border-2 border-dashed border-primary bg-primary/10 p-4"
              data-testid="drop-overlay"
            >
              <span className="rounded-lg bg-primary px-4 py-2 text-center text-sm font-semibold text-primary-foreground shadow-md">
                Drop your art to add it to the {catalogSide.label.toLowerCase()}
              </span>
            </div>
          ) : null}
          {(product.decoration ?? "Printed") !== "Printed" && elements.length > 0 ? (
            <div className="mt-3 flex justify-center">
              <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => void showCloseUp()}>
                <ZoomIn className="h-4 w-4" />
                See it {(product.decoration ?? "").toLowerCase()} up close
              </Button>
            </div>
          ) : null}
          {closeUp ? (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Close-up"
              className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 p-4"
              onClick={() => setCloseUp("")}
              onKeyDown={(e) => e.key === "Escape" && setCloseUp("")}
            >
              <div className="w-full max-w-[640px] rounded-xl bg-card p-3" onClick={(e) => e.stopPropagation()}>
                {/* eslint-disable-next-line @next/next/no-img-element -- drawn in the browser */}
                <img src={closeUp} alt={`Close-up of your ${(product.decoration ?? "").toLowerCase()} design`} className="w-full rounded-lg" />
                <p className="mt-2 text-xs text-muted-foreground">
                  A preview of the finish. Stitching and texture on the real item will vary a little.
                </p>
                <Button type="button" autoFocus className="mt-2 w-full" onClick={() => setCloseUp("")}>
                  Close
                </Button>
              </div>
            </div>
          ) : null}
          <p className="mt-2 text-center text-xs text-muted-foreground">
            We save your artwork and a preview of your design so our team can help with your order.
          </p>
        </section>

        {/* Options */}
        <aside className="order-3 space-y-4">
          {selected?.type === "image" && <Panel title="Edit image">{editControls}</Panel>}

          {product.itemNumber ? (
            <span className="inline-flex w-fit items-center gap-1 rounded-full border border-border bg-muted px-3 py-1 text-xs font-semibold text-muted-foreground">
              Style {customerSku(product.itemNumber)}
            </span>
          ) : null}

          {colors.length > 1 ? (
            <Panel title="Product color">
              <Swatches
                label="Product color"
                colors={colors}
                value={color.hex}
                onPick={(hex) => {
                  const next = colors.find((c) => c.hex === hex);
                  if (next && next.id !== design.colorId) commit((d) => ({ ...d, colorId: next.id }));
                }}
              />
            </Panel>
          ) : null}

          <Panel title="Colors detected">
            <p className="text-xs text-muted-foreground">
              {(product.decoration ?? "Printed") === "Printed"
                ? "Each colour in your design is counted separately, and your order is priced on this."
                : `${product.decoration} items are priced per decorated side, not by color.`}
            </p>
            <ul className="mt-3 space-y-2">
              {sideColorInfo.map((s) => {
                const photoColors = [...new Set(s.imageSrcs.flatMap((src) => imagePalettes[src] ?? []))];
                const analyzing = s.imageSrcs.some((src) => !(src in imagePalettes));
                // A photo or shaded picture has no countable colors.
                const shaded = s.imageSrcs.some((src) => imagePalettes[src]?.length === 0);
                const colorCount = new Set([...s.colors, ...photoColors]).size;
                const hasContent = s.colors.length > 0 || s.imageSrcs.length > 0;

                return (
                  <li key={s.sideId} className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-muted-foreground">{s.label}</span>
                    {!hasContent ? (
                      <span className="text-muted-foreground">Blank</span>
                    ) : analyzing ? (
                      <span className="font-medium text-muted-foreground">Reading your art…</span>
                    ) : (
                      <span className="font-medium">
                        {shaded ? "Full color" : `${colorCount} ${colorCount === 1 ? "color" : "colors"}`}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            {(product.decoration ?? "Printed") === "Printed" && sideColorInfo.some((s) => s.imageSrcs.length > 0) && (
              <p className="mt-3 text-xs text-muted-foreground">
                A side with uploaded or AI art is priced as full color ({pricing.maxColors} colors), however many it has.
              </p>
            )}
          </Panel>

          <Panel title={`${product.sizes.length ? "Sizes" : "Quantity"} & price${price.quantity > 0 ? ` — ${price.quantity} total` : ""}`}>
            <div className="grid grid-cols-3 gap-2">
              {productSizes(product).map((size) => (
                <div key={size}>
                  <Label
                    htmlFor={`qty-${size}`}
                    className="mb-1 block text-xs text-muted-foreground"
                  >
                    {quantityLabel(product, size)}
                  </Label>
                  <Input
                    id={`qty-${size}`}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={9999}
                    value={quantities[size] ?? 0}
                    onChange={(e) => {
                      const n = Math.min(
                        9999,
                        Math.max(0, Math.floor(Number(e.target.value) || 0)),
                      );
                      setQuantities((q) => ({ ...q, [size]: n }));
                    }}
                  />
                </div>
              ))}
            </div>

            {price.quantity === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Enter how many you want{product.sizes.length > 1 ? " of each size" : ""}.
              </p>
            ) : null}

            <div className="mt-4 space-y-2">
              <Label htmlFor="rush-select" className="block text-xs text-muted-foreground">
                Delivery timeline
              </Label>
              <Select value={effectiveRushId} onValueChange={setRushId}>
                <SelectTrigger id="rush-select" aria-label="Delivery timeline">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {pricing.rushOptions.map((o) => (
                    <SelectItem key={o.id} value={o.id}>
                      {o.label} · {o.days}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {priced ? null : (
              <p className="mt-4 rounded-lg bg-highlight px-3 py-2 text-sm font-medium text-highlight-foreground">
                This item is coming soon. Save your design below and we&apos;ll follow up with pricing.
              </p>
            )}
            <dl
              className={cn("mt-4 space-y-1.5 border-t border-border pt-3 text-sm", !priced && "hidden")}
              data-testid="price-summary"
            >
              <div className="flex justify-between">
                <dt className="text-muted-foreground">
                  {price.quantity} {price.quantity === 1 ? "piece" : "pieces"}
                </dt>
                <dd>
                  {money.format(
                    price.garments +
                      price.printing +
                      price.sizeUpcharges +
                      price.delivery +
                      price.rush,
                  )}
                </dd>
              </div>
              {price.discount > 0 && (
                <div className="flex justify-between text-success">
                  <dt>Quantity discount ({Math.round(price.discountRate * 100)}%)</dt>
                  <dd>−{money.format(price.discount)}</dd>
                </div>
              )}
              <div className="flex items-end justify-between border-t border-border pt-2.5">
                <dt className="font-semibold">Total</dt>
                <dd className="text-right">
                  <div className="font-display text-2xl font-extrabold" data-testid="price-total">
                    {money.format(price.total)}
                  </div>
                  {price.quantity > 0 && (
                    <div className="text-xs text-muted-foreground">
                      {money.format(price.each)} each
                    </div>
                  )}
                </dd>
              </div>
            </dl>
            {priced ? <ShippingIncluded className="mt-3" /> : null}
            {priced && price.nextBreak && price.quantity > 0 && (
              <p className="mt-3 rounded-lg bg-highlight px-3 py-2 text-xs font-medium text-highlight-foreground">
                Add {price.nextBreak.min - price.quantity} more to save{" "}
                {Math.round(price.nextBreak.discount * 100)}% on the order.
              </p>
            )}
            <Button className="mt-4 w-full gap-1.5" disabled={!priced || price.quantity < 1 || addingToCart} onClick={() => void handleAddToCart()}>
              <ShoppingCart className="h-4 w-4" />
              Add to cart
            </Button>
          </Panel>

          <Panel title="Save your design">
            <p className="text-xs text-muted-foreground">
              {savedToken
                ? "We'll save this as a new version of the same link, so you can always come back to the latest one."
                : "Get a link back to this design so you can finish it later, or pick up where you left off."}
            </p>
            <div className="mt-3 space-y-2">
              <div className="space-y-1">
                <Label htmlFor="save-name" className="text-xs text-muted-foreground">
                  Name (optional)
                </Label>
                <Input
                  id="save-name"
                  value={saveName}
                  onChange={(e) => setSaveName(e.target.value)}
                  placeholder="Jamie"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="save-email" className="text-xs text-muted-foreground">
                  Email
                </Label>
                <Input
                  id="save-email"
                  type="email"
                  value={saveEmail}
                  onChange={(e) => setSaveEmail(e.target.value)}
                  placeholder="you@email.com"
                />
              </div>
              <Button
                className="w-full"
                disabled={saveStatus === "saving"}
                onClick={() => void handleSaveDesign()}
              >
                {saveStatus === "saving" ? "Saving…" : savedToken ? "Save this version" : "Save & get a link"}
              </Button>
              {saveStatus === "error" && (
                <p className="text-xs text-destructive">{saveError}</p>
              )}
              {savedLink && (
                <div className="space-y-1.5 rounded-lg border border-border bg-stage p-2.5">
                  <p className="text-xs font-medium">
                    {saveStatus === "saved" ? "Saved! Your link:" : "Your link:"}
                  </p>
                  <div className="flex items-center gap-1.5">
                    <Input readOnly value={savedLink} className="text-xs" />
                    <Button
                      type="button"
                      variant="outline"
                      className="shrink-0"
                      onClick={() => {
                        navigator.clipboard.writeText(savedLink);
                        toast.success("Link copied.");
                      }}
                    >
                      Copy
                    </Button>
                  </div>
                  {saveEmailed && (
                    <p className="text-xs text-muted-foreground">
                      We also emailed this link to {saveEmail}.
                    </p>
                  )}
                </div>
              )}
            </div>
          </Panel>
        </aside>
        </main>
      </div>
      <CartModal open={cartOpen} onClose={() => setCartOpen(false)} products={products} />
    </div>
  );
}
