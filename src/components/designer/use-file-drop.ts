import { useEffect, useRef, useState } from "react";

/**
 * Takes files dragged in from the shopper's computer, dropped anywhere on the
 * page, so a near miss never makes the browser open the file and lose the
 * design. Returns true while a file is being dragged over the page.
 */
export function useFileDrop(onFiles: (files: File[]) => void): boolean {
  const [dragging, setDragging] = useState(false);
  const handler = useRef(onFiles);
  useEffect(() => {
    handler.current = onFiles;
  });

  useEffect(() => {
    // Pictures already on the page can be dragged too, and browsers call those files.
    let fromThisPage = false;
    const wanted = (e: DragEvent) => !fromThisPage && Boolean(e.dataTransfer?.types.includes("Files"));
    const start = () => {
      fromThisPage = true;
    };
    const end = () => {
      fromThisPage = false;
      setDragging(false);
    };
    const over = (e: DragEvent) => {
      if (!wanted(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      setDragging(true);
    };
    const leave = (e: DragEvent) => {
      // No related target means the file left the window.
      if (!e.relatedTarget) setDragging(false);
    };
    // A drag that started here can end without the browser saying so; the next click clears it.
    const press = () => {
      fromThisPage = false;
    };
    const drop = (e: DragEvent) => {
      setDragging(false);
      const take = wanted(e);
      fromThisPage = false;
      if (!take) return;
      e.preventDefault();
      handler.current([...(e.dataTransfer?.files ?? [])]);
    };
    const events = { dragstart: start, dragend: end, dragenter: over, dragover: over, dragleave: leave, drop, pointerdown: press } as const;
    for (const [name, listener] of Object.entries(events)) window.addEventListener(name, listener as EventListener);
    return () => {
      for (const [name, listener] of Object.entries(events)) window.removeEventListener(name, listener as EventListener);
    };
  }, []);

  return dragging;
}
