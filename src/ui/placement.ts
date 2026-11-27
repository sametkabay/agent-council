/** Where a floating panel goes next to its anchor, kept inside the viewport. Pure. */

export interface Box {
  top: number;
  left: number;
  right: number;
  bottom: number;
}

export type Placement = "bottom-start" | "bottom-end";

export interface Placed {
  top: number;
  left: number;
  side: "bottom" | "top";
  /** Room the panel may use on that side. */
  maxHeight: number;
}

export function placePanel(
  anchor: Box,
  panel: { width: number; height: number },
  viewport: { width: number; height: number },
  placement: Placement,
  gap = 6,
  margin = 8,
): Placed {
  const wanted = placement === "bottom-start" ? anchor.left : anchor.right - panel.width;
  const left = Math.max(margin, Math.min(wanted, viewport.width - panel.width - margin));
  const below = Math.max(0, viewport.height - anchor.bottom - gap - margin);
  const above = Math.max(0, anchor.top - gap - margin);
  // Below unless it does not fit there and there is more room above.
  if (panel.height <= below || below >= above) return { top: anchor.bottom + gap, left, side: "bottom", maxHeight: below };
  const height = Math.min(panel.height, above);
  return { top: anchor.top - gap - height, left, side: "top", maxHeight: above };
}
