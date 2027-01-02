"use client";

import { useLayoutEffect, useRef } from "react";

import type { ArtEl } from "./design-state";
import { renderArt } from "./draw-element";

/** Clip art with a border on screen, where one pixel is one print unit. */
export function FramedArt({ el }: { el: ArtEl }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const look = JSON.stringify([el.art, el.color, el.size, el.border]);

  useLayoutEffect(() => {
    let current = true;
    renderArt(el, 1)
      .then((made) => {
        const canvas = ref.current;
        if (!current || !made || !canvas) return;
        canvas.width = made.canvas.width;
        canvas.height = made.canvas.height;
        canvas.getContext("2d")?.drawImage(made.canvas, 0, 0);
        canvas.style.width = `${made.width}px`;
        canvas.style.height = `${made.height}px`;
      })
      .catch((error) => console.error("Couldn't draw the border", error));
    return () => {
      current = false;
    };
    // `look` stands in for `el`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [look]);

  return <canvas ref={ref} role="img" aria-label={el.art} data-testid="framed-art" style={{ display: "block", maxWidth: "none", width: el.size, height: el.size }} />;
}
