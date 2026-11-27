/**
 * Scrolls `container` just enough to show `row`, and nothing else. `Element.scrollIntoView` may also
 * move the page behind a floating panel, and a page scroll closes the panel.
 */
export function scrollRowIntoView(row: HTMLElement | null, container: HTMLElement | null): void {
  if (!row || !container) return;
  const box = container.getBoundingClientRect();
  const at = row.getBoundingClientRect();
  if (at.top < box.top) container.scrollTop -= box.top - at.top;
  else if (at.bottom > box.bottom) container.scrollTop += at.bottom - box.bottom;
}
