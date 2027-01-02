"use client";

import { useLayoutEffect, useRef } from "react";

import type { TextEl } from "./design-state";
import { fontOf, renderText } from "./text-art";

/** Curved or decorated text on screen. With `fit` it shrinks to its container; otherwise one pixel is one print unit. */
export function TextArt({ el, fit = false }: { el: TextEl; fit?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const look = JSON.stringify([el.text, el.font, el.size, el.color, el.bold, el.italic, el.effect, el.effectColor, el.effectColor2, el.amount, el.curve, el.spacing]);

  useLayoutEffect(() => {
    let current = true;
    const draw = () => {
      const canvas = ref.current;
      if (!current || !canvas) return;
      const made = renderText(el, 1);
      canvas.width = made.canvas.width;
      canvas.height = made.canvas.height;
      canvas.getContext("2d")?.drawImage(made.canvas, 0, 0);
      if (!fit) {
        canvas.style.width = `${made.width}px`;
        canvas.style.height = `${made.height}px`;
      }
    };
    draw();
    // Again once the font has arrived.
    document.fonts.load(fontOf(el), el.text).then(draw, () => {});
    return () => {
      current = false;
    };
    // `look` stands in for `el`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [look, fit]);

  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={el.text}
      data-testid="text-art"
      style={fit ? { display: "block", maxWidth: "100%", maxHeight: "100%" } : { display: "block", maxWidth: "none" }}
    />
  );
}
