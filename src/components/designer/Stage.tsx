"use client";

import type { Decoration } from "@/lib/designer-catalog";
import { decorateElement } from "./decorate";
import { RotateCw, Scaling, Trash2 } from "lucide-react";
import Image from "next/image";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { sidePhotoUrl, uploadedPhotoKey, type ProductSide } from "@/lib/designer-catalog";
import { cn } from "@/lib/utils";

import { ART } from "./art";
import { UNIT_WIDTH, type DesignEl, type Transform } from "./design-state";
import { isFancy } from "./text-art";
import { FramedArt } from "./FramedArt";
import { TextArt } from "./TextArt";

interface StageProps {
  productId: string;
  side: ProductSide;
  productName: string;
  colorId: string;
  colorHex: string;
  /** Staff-uploaded photos, keyed by sidePhotoUrl(side, colorId); outranks the naming-convention guess. */
  imageOverrides: Record<string, string>;
  elements: DesignEl[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** `first` is true for the first change of a drag, so it becomes one undo step. */
  onTransform: (id: string, patch: Transform, first: boolean) => void;
  /** Removes the selected element. */
  onDelete?: () => void;
  /** Set for the one above-the-fold Stage on a page (the main design canvas) -- never for cart thumbnails. */
  priority?: boolean;
  /** How the product is decorated; anything but printing changes how the artwork is drawn. */
  decoration?: Decoration;
}

function ElContent({ el }: { el: DesignEl }) {
  if (el.type === "text" && isFancy(el)) return <TextArt el={el} />;
  if (el.type === "text") {
    return (
      <div
        style={{
          fontFamily: `"${el.font}", sans-serif`,
          fontSize: el.size,
          color: el.color,
          fontWeight: el.bold ? 700 : 400,
          fontStyle: el.italic ? "italic" : "normal",
          lineHeight: 1.1,
          whiteSpace: "pre",
          textAlign: "center",
        }}
      >
        {el.text || " "}
      </div>
    );
  }
  if (el.type === "art" && el.border) return <FramedArt el={el} />;
  if (el.type === "art") {
    const Icon = ART.find((a) => a.id === el.art)?.icon;
    return Icon ? (
      <Icon style={{ width: el.size, height: el.size, color: el.color, display: "block" }} />
    ) : null;
  }
  return (
    <img
      src={el.src}
      alt={el.name}
      draggable={false}
      style={{ width: el.size, height: el.size / el.aspect, display: "block", maxWidth: "none" }}
    />
  );
}

/** An element shown the way it will be applied. The plain version stays underneath, unseen, so sizing and dragging work the same. */
function DecoratedEl({ el, decoration, garmentHex, px }: { el: DesignEl; decoration: Exclude<Decoration, "Printed">; garmentHex: string; px: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<{ width: number; height: number; of: number } | null>(null);
  // Everything that changes how it looks; moving or rotating it doesn't.
  const look = JSON.stringify({ ...el, id: "", x: 0, y: 0, rotation: 0, src: undefined });
  const src = el.type === "image" ? el.src : "";
  useEffect(() => {
    let current = true;
    // Waiting a moment keeps typing and resizing smooth; the last picture just stretches meanwhile.
    const timer = setTimeout(() => {
      decorateElement(el, decoration, garmentHex, px)
        .then((made) => {
          const canvas = canvasRef.current;
          if (!current || !made || !canvas) return;
          canvas.width = made.canvas.width;
          canvas.height = made.canvas.height;
          canvas.getContext("2d")?.drawImage(made.canvas, 0, 0);
          setSize({ width: made.width, height: made.height, of: el.size });
        })
        .catch((error) => console.error("Couldn't preview the decoration", error));
    }, 90);
    return () => {
      current = false;
      clearTimeout(timer);
    };
    // `look` and `src` stand in for `el`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [look, src, decoration, garmentHex, px]);
  return (
    <>
      <div style={{ opacity: size ? 0 : 1 }}>
        <ElContent el={el} />
      </div>
      <canvas
        ref={canvasRef}
        data-decoration={decoration}
        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
        style={{ width: size ? (size.width * el.size) / size.of : 0, height: size ? (size.height * el.size) / size.of : 0, maxWidth: "none" }}
      />
    </>
  );
}

const elStyle = (el: DesignEl) => ({
  left: el.x,
  top: el.y,
  transform: `translate(-50%, -50%) rotate(${el.rotation}deg)`,
});

export function hexToMatrix(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  return `${r} 0 0 0 0  0 ${g} 0 0 0  0 0 ${b} 0 0  0 0 0 1 0`;
}

export function Stage({
  productId,
  side,
  productName,
  colorId,
  colorHex,
  imageOverrides,
  elements,
  selectedId,
  onSelect,
  onTransform,
  onDelete,
  priority = false,
  decoration = "Printed",
}: StageProps) {
  const areaRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const [snapped, setSnapped] = useState(false);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const node = areaRef.current;
    if (!node) return;
    const measure = () => setScale(node.clientWidth / UNIT_WIDTH);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const { printArea } = side;
  const unitHeight = (UNIT_WIDTH * printArea.height) / printArea.width;
  const selected = elements.find((el) => el.id === selectedId) ?? null;

  // Try, in order: a staff-uploaded photo, the same path guessed by naming
  // convention (for one dropped straight into public/products), then the
  // tinted base placeholder. onError below advances past whichever 404s.
  const overrideKey = uploadedPhotoKey(productId, side, colorId);
  const guessedUrl = sidePhotoUrl(side, colorId);
  const candidates = [imageOverrides[overrideKey], guessedUrl, side.image].filter(
    (src, i, arr): src is string => Boolean(src) && arr.indexOf(src) === i,
  );
  const [attempt, setAttempt] = useState(0);
  useEffect(() => setAttempt(0), [overrideKey, imageOverrides]);
  const imageSrc = candidates[Math.min(attempt, candidates.length - 1)];
  const tinted = imageSrc === side.image;

  /** Runs `onMove` with the pointer position until the pointer is released. */
  function track(e: ReactPointerEvent, onMove: (ev: PointerEvent, first: boolean) => void) {
    e.preventDefault();
    e.stopPropagation();
    let first = true;
    setDragging(true);
    const move = (ev: PointerEvent) => {
      onMove(ev, first);
      first = false;
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      setDragging(false);
      setSnapped(false);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  /** Screen position of an element's centre. */
  function centerOf(el: DesignEl) {
    const rect = areaRef.current?.getBoundingClientRect();
    return { x: (rect?.left ?? 0) + el.x * scale, y: (rect?.top ?? 0) + el.y * scale };
  }

  function startMove(e: ReactPointerEvent, el: DesignEl) {
    onSelect(el.id);
    const startX = e.clientX;
    const startY = e.clientY;
    track(e, (ev, first) => {
      let x = el.x + (ev.clientX - startX) / scale;
      const y = el.y + (ev.clientY - startY) / scale;
      const snap = Math.abs(x - UNIT_WIDTH / 2) < 12;
      if (snap) x = UNIT_WIDTH / 2;
      setSnapped(snap);
      onTransform(el.id, { x, y }, first);
    });
  }

  function startResize(e: ReactPointerEvent, el: DesignEl) {
    const c = centerOf(el);
    const startDist = Math.hypot(e.clientX - c.x, e.clientY - c.y) || 1;
    track(e, (ev, first) => {
      const dist = Math.hypot(ev.clientX - c.x, ev.clientY - c.y);
      const size = Math.min(2000, Math.max(24, (el.size * dist) / startDist));
      onTransform(el.id, { size }, first);
    });
  }

  function startRotate(e: ReactPointerEvent, el: DesignEl) {
    const c = centerOf(el);
    track(e, (ev, first) => {
      let rotation = (Math.atan2(ev.clientY - c.y, ev.clientX - c.x) * 180) / Math.PI + 90;
      const nearest = Math.round(rotation / 45) * 45;
      if (Math.abs(rotation - nearest) < 4) rotation = nearest;
      onTransform(el.id, { rotation: ((Math.round(rotation) % 360) + 360) % 360 }, first);
    });
  }

  const handle = scale > 0 ? 26 / scale : 0;
  const layerStyle = {
    width: UNIT_WIDTH,
    height: unitHeight,
    transform: `scale(${scale})`,
    transformOrigin: "top left",
  };
  const showArea = dragging || selected !== null || elements.length === 0;

  return (
    <div
      className="relative mx-auto aspect-square w-full max-w-[640px] select-none"
      onPointerDown={() => onSelect(null)}
      data-testid="stage"
    >
      <svg className="absolute h-0 w-0" aria-hidden="true">
        <filter id="garment-tint" colorInterpolationFilters="sRGB">
          <feColorMatrix type="matrix" values={hexToMatrix(colorHex)} />
        </filter>
      </svg>
      <Image
        key={imageSrc}
        src={imageSrc}
        onError={() => setAttempt((a) => Math.min(a + 1, candidates.length - 1))}
        alt={`${productName}, ${side.label.toLowerCase()} view`}
        fill
        sizes="(max-width: 640px) 100vw, 640px"
        priority={priority}
        draggable={false}
        unoptimized={imageSrc === side.image}
        className="animate-in fade-in object-contain duration-200 ease-out"
        style={tinted ? { filter: "url(#garment-tint)" } : undefined}
      />

      <div
        ref={areaRef}
        className={cn(
          "absolute rounded-sm outline-dashed outline-1 transition-[outline-color]",
          showArea ? "outline-print-guide" : "outline-transparent",
        )}
        style={{
          left: `${printArea.left}%`,
          top: `${printArea.top}%`,
          width: `${printArea.width}%`,
          height: `${printArea.height}%`,
        }}
      >
        {elements.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-2 text-center text-xs font-medium text-print-guide">
            Your design goes here
          </div>
        )}
        {snapped && (
          <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-primary" />
        )}

        {scale > 0 && (
          <>
            <div className="absolute inset-0 overflow-hidden">
              <div className="absolute left-0 top-0" style={layerStyle}>
                {elements.map((el) => (
                  <div
                    key={el.id}
                    data-testid="design-element"
                    className="absolute cursor-move touch-none"
                    style={elStyle(el)}
                    onPointerDown={(e) => startMove(e, el)}
                  >
                    {decoration === "Printed" ? (
                      <ElContent el={el} />
                    ) : (
                      <DecoratedEl el={el} decoration={decoration} garmentHex={colorHex} px={scale * Math.min(2, window.devicePixelRatio || 1)} />
                    )}
                  </div>
                ))}
              </div>
            </div>

            {selected && (
              <div className="pointer-events-none absolute inset-0">
                <div className="absolute left-0 top-0" style={layerStyle}>
                  <div
                    className="absolute"
                    style={{
                      ...elStyle(selected),
                      outline: `${2 / scale}px solid var(--primary)`,
                      outlineOffset: 6 / scale,
                    }}
                  >
                    <div className="invisible">
                      <ElContent el={selected} />
                    </div>
                    <button
                      type="button"
                      aria-label="Rotate"
                      className="pointer-events-auto absolute flex cursor-grab touch-none items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md"
                      style={{
                        width: handle,
                        height: handle,
                        left: "50%",
                        top: -handle * 1.6,
                        marginLeft: -handle / 2,
                      }}
                      onPointerDown={(e) => startRotate(e, selected)}
                    >
                      <RotateCw style={{ width: handle * 0.55, height: handle * 0.55 }} />
                    </button>
                    {onDelete && (
                      <button
                        type="button"
                        aria-label="Remove from product"
                        title="Delete"
                        className="pointer-events-auto absolute flex cursor-pointer touch-none items-center justify-center rounded-full shadow-md"
                        style={{
                          width: handle,
                          height: handle,
                          right: -handle * 0.9,
                          top: -handle * 0.9,
                          backgroundColor: "#c8302e",
                          color: "#fff",
                        }}
                        // Otherwise the press reaches the product underneath and deselects first.
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={onDelete}
                      >
                        <Trash2 style={{ width: handle * 0.55, height: handle * 0.55 }} />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Resize"
                      className="pointer-events-auto absolute flex cursor-nwse-resize touch-none items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md"
                      style={{
                        width: handle,
                        height: handle,
                        right: -handle * 0.9,
                        bottom: -handle * 0.9,
                      }}
                      onPointerDown={(e) => startResize(e, selected)}
                    >
                      <Scaling style={{ width: handle * 0.55, height: handle * 0.55 }} />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
