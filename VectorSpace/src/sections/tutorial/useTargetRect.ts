/**
 * @file        useTargetRect.ts
 * @project     VectorSpace
 * @author      Daniel
 * @brief       Finds a part of the editor by its data-tour name (for example
 *              <nav data-tour="steps">) and keeps track of where it is on screen, so a
 *              tutorial card or spotlight can sit next to it.
 *
 *              Why a name and not fixed pixels: the 3.06 prototype hard-codes boxes like
 *              [302, 20, 308, 56]. In the real editor the top bar, catalogue and panel move
 *              when the window resizes or the catalogue slides, so we measure the real element.
 *
 *              It re-measures every animation frame while it is in use, but only re-renders
 *              when the box actually moved. That keeps it right during the catalogue's slide
 *              animation without extra wiring, and it costs one getBoundingClientRect a frame.
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/

import { useEffect, useState } from "react";

export type TargetRect = { top: number; left: number; width: number; height: number };

// the selector for a tour name, e.g. "catalogue" -> [data-tour="catalogue"]
export const tourSelector = (name: string) => `[data-tour="${name}"]`;

const sameRect = (a: TargetRect | null, b: TargetRect | null) =>
  a === b ||
  (!!a && !!b && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height);

/**
 * Where the element named `name` is on screen, or null when it is not in the page
 * (or has no size, e.g. it is hidden). Pass null to stop measuring.
 */
export function useTargetRect(name: string | null): TargetRect | null {
  const [rect, setRect] = useState<TargetRect | null>(null);

  useEffect(() => {
    if (!name) {
      setRect(null);
      return;
    }
    let frame = 0;
    let last: TargetRect | null = null;

    const measure = () => {
      const el = document.querySelector(tourSelector(name));
      const box = el?.getBoundingClientRect();
      const next: TargetRect | null =
        box && box.width > 0 && box.height > 0
          ? { top: Math.round(box.top), left: Math.round(box.left), width: Math.round(box.width), height: Math.round(box.height) }
          : null;
      // only re-render when it moved, so a still screen costs nothing but the measure
      if (!sameRect(last, next)) {
        last = next;
        setRect(next);
      }
      frame = requestAnimationFrame(measure);
    };

    measure();
    return () => cancelAnimationFrame(frame);
  }, [name]);

  return rect;
}
