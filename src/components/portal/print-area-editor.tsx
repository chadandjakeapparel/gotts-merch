"use client";

import { type PointerEvent as ReactPointerEvent, useRef } from "react";
import { hexToMatrix } from "@/components/designer/Stage";
import type { PrintArea } from "@/lib/designer-catalog";

function clamp(area: PrintArea): PrintArea {
  const width = Math.min(100, Math.max(4, area.width));
  const height = Math.min(100, Math.max(4, area.height));
  const left = Math.min(100 - width, Math.max(0, area.left));
  const top = Math.min(100 - height, Math.max(0, area.top));
  return { left, top, width, height };
}

/** A draggable, resizable box over a product photo -- sets where a design must stay within that side. */
export function PrintAreaEditor({
  imageSrc,
  tinted,
  colorHex,
  area,
  onChange,
}: {
  imageSrc: string;
  tinted: boolean;
  colorHex: string;
  area: PrintArea;
  onChange: (area: PrintArea) => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);

  function track(e: ReactPointerEvent, onMove: (dxPct: number, dyPct: number) => void) {
    e.preventDefault();
    e.stopPropagation();
    const rect = boxRef.current?.parentElement?.getBoundingClientRect();
    if (!rect) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const move = (ev: PointerEvent) => {
      onMove(((ev.clientX - startX) / rect.width) * 100, ((ev.clientY - startY) / rect.height) * 100);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  function startDrag(e: ReactPointerEvent) {
    const start = area;
    track(e, (dx, dy) => onChange(clamp({ ...start, left: start.left + dx, top: start.top + dy })));
  }

  function startResize(e: ReactPointerEvent) {
    const start = area;
    track(e, (dx, dy) => onChange(clamp({ ...start, width: start.width + dx, height: start.height + dy })));
  }

  return (
    <div className="portal-pa-canvas">
      <svg aria-hidden="true" style={{ position: "absolute", height: 0, width: 0 }}>
        <filter id="pa-tint" colorInterpolationFilters="sRGB">
          <feColorMatrix type="matrix" values={hexToMatrix(colorHex)} />
        </filter>
      </svg>
      <img
        alt=""
        className="portal-pa-image"
        draggable={false}
        src={imageSrc}
        style={tinted ? { filter: "url(#pa-tint)" } : undefined}
      />
      <div
        className="portal-pa-box"
        onPointerDown={startDrag}
        ref={boxRef}
        style={{ left: `${area.left}%`, top: `${area.top}%`, width: `${area.width}%`, height: `${area.height}%` }}
      >
        <div
          aria-label="Resize"
          className="portal-pa-handle"
          onPointerDown={(e) => {
            e.stopPropagation();
            startResize(e);
          }}
          role="button"
        />
      </div>
    </div>
  );
}
