export interface WindowInput {
  scrollTop: number;
  viewport: number;
  rowHeight: number;
  count: number;
  /** Rows kept above and below the visible ones. */
  overscan?: number;
}

export interface VirtualWindow {
  /** First rendered row index. */
  start: number;
  /** One past the last rendered row index. */
  end: number;
  /** Height of the spacer above the first rendered row. */
  offsetTop: number;
  /** Height of the whole list. */
  totalHeight: number;
}

/**
 * The rows to draw for a scroll position. Row height is fixed, so the window is plain arithmetic:
 * `top = floor(scrollTop / rowHeight) - overscan` up to the last visible row plus `overscan`.
 */
export function virtualWindow({ scrollTop, viewport, rowHeight, count, overscan = 8 }: WindowInput): VirtualWindow {
  const total = Math.max(0, count) * rowHeight;
  if (count <= 0 || rowHeight <= 0) return { start: 0, end: 0, offsetTop: 0, totalHeight: 0 };
  const first = Math.floor(Math.max(0, scrollTop) / rowHeight);
  const visible = Math.ceil(Math.max(0, viewport) / rowHeight) + 1;
  const start = Math.min(count - 1, Math.max(0, first - overscan));
  const end = Math.min(count, first + visible + overscan);
  return { start, end, offsetTop: start * rowHeight, totalHeight: total };
}

/** The scroll position that brings row `index` into view with the least movement. */
export function scrollTopFor(index: number, rowHeight: number, viewport: number, current: number): number {
  const top = index * rowHeight;
  const bottom = top + rowHeight;
  if (top < current) return top;
  if (bottom > current + viewport) return Math.max(0, bottom - viewport);
  return current;
}

/** The scroll position that centres row `index`. */
export function centerScrollTop(index: number, rowHeight: number, viewport: number, count: number): number {
  const max = Math.max(0, count * rowHeight - viewport);
  return Math.min(max, Math.max(0, index * rowHeight - (viewport - rowHeight) / 2));
}
