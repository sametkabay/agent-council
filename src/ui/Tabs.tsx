import { useCallback, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { cx } from "./cx.ts";
import {
  centeredScrollLeft,
  resolveTabKeyIndex,
  tabStripFadeMaskGradient,
  tabStripScrollEdgeAttr,
  tabStripScrollEdges,
} from "./settingsTabs.ts";

export interface TabItem {
  id: string;
  label: string;
  icon?: ReactNode;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  /** The indicator slides only when it already had a place; its first placement just appears. */
  slide: boolean;
}

/**
 * Tabs with automatic activation (WAI-ARIA tabs). Arrow keys wrap, Home and End jump, only the
 * selected tab is a tab stop (so the roving index is always the selected one, and
 * `resolveTablistBlurFocusIndex` from agent-arena has nothing to reset here). A vertical rail on desktop, a horizontal strip below that; the strip
 * scrolls, fades at the edges that still hide tabs and keeps the selected tab in view.
 * Every panel stays mounted (hidden) so the state of a tab survives switching.
 */
export function Tabs({
  tabs,
  selected,
  onSelect,
  label,
  orientation,
  children,
}: {
  tabs: readonly TabItem[];
  selected: string;
  onSelect: (id: string) => void;
  label: string;
  orientation: "horizontal" | "vertical";
  children: (id: string) => ReactNode;
}) {
  const prefix = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = Math.max(0, tabs.findIndex((tab) => tab.id === selected));
  const [edges, setEdges] = useState({ left: false, right: false });
  const [box, setBox] = useState<Box>({ x: 0, y: 0, w: 0, h: 0, slide: false });
  const horizontal = orientation === "horizontal";

  const measure = useCallback(() => {
    const list = listRef.current;
    const tab = tabRefs.current[selectedIndex];
    if (list) setEdges(tabStripScrollEdges({ scrollLeft: list.scrollLeft, clientWidth: list.clientWidth, scrollWidth: list.scrollWidth }));
    if (tab) setBox((prev) => ({ x: tab.offsetLeft, y: tab.offsetTop, w: tab.offsetWidth, h: tab.offsetHeight, slide: prev.w > 0 }));
  }, [selectedIndex]);

  useLayoutEffect(() => {
    measure();
    const list = listRef.current;
    if (!list || typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    // A label can change width on its own (language switch, late font) while the strip keeps its size.
    for (const tab of tabRefs.current) if (tab) observer.observe(tab);
    return () => observer.disconnect();
  }, [measure, orientation, tabs.length]);

  // Keep the selected tab in view on a scrolling strip.
  useLayoutEffect(() => {
    const list = listRef.current;
    const tab = tabRefs.current[selectedIndex];
    if (!horizontal || !list || !tab || list.scrollWidth <= list.clientWidth) return;
    const left = centeredScrollLeft({ tabLeft: tab.offsetLeft, tabWidth: tab.offsetWidth, stripClientWidth: list.clientWidth, stripScrollWidth: list.scrollWidth });
    if (typeof list.scrollTo === "function") list.scrollTo({ left });
    else list.scrollLeft = left;
  }, [selectedIndex, horizontal]);

  // The selection can change without a key press here (hash navigation, back/forward). When focus
  // sat on another tab of this list, follow the selection so focus is never on a `tabindex=-1` tab.
  // Focus outside the list stays where it is.
  useLayoutEffect(() => {
    const list = listRef.current;
    const tab = tabRefs.current[selectedIndex];
    const active = document.activeElement;
    if (!list || !tab || !active || active === tab || !list.contains(active)) return;
    if (active instanceof HTMLElement && active.getAttribute("role") === "tab") tab.focus({ preventScroll: true });
  }, [selectedIndex]);

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const next = resolveTabKeyIndex(event, index, tabs.length);
    const tab = next === null ? undefined : tabs[next];
    if (next === null || !tab) return;
    event.preventDefault();
    tabRefs.current[next]?.focus();
    onSelect(tab.id);
  };

  const mask = horizontal ? tabStripFadeMaskGradient(edges) : undefined;
  const style = {
    "--ind-x": `${box.x}px`,
    "--ind-y": `${box.y}px`,
    "--ind-w": `${box.w}px`,
    "--ind-h": `${box.h}px`,
    ...(mask ? { maskImage: mask, WebkitMaskImage: mask } : {}),
  } as CSSProperties;

  return (
    <div className={cx("tabs", `tabs--${orientation}`)}>
      <div
        ref={listRef}
        role="tablist"
        aria-label={label}
        aria-orientation={orientation}
        className="tabs__list"
        data-scroll-edge={horizontal ? tabStripScrollEdgeAttr(edges) : undefined}
        style={style}
        onScroll={measure}
      >
        <span className="tabs__indicator" data-slide={box.slide || undefined} aria-hidden="true" />
        {tabs.map((tab, index) => {
          const isSelected = tab.id === selected;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[index] = el;
              }}
              id={`${prefix}-tab-${tab.id}`}
              type="button"
              role="tab"
              className="tabs__tab"
              aria-selected={isSelected}
              aria-controls={`${prefix}-panel-${tab.id}`}
              tabIndex={isSelected ? 0 : -1}
              data-autofocus={isSelected ? "" : undefined}
              onClick={() => onSelect(tab.id)}
              onKeyDown={(event) => onKeyDown(event, index)}
            >
              {tab.icon ? <span className="tabs__icon" aria-hidden="true">{tab.icon}</span> : null}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>
      <div className="tabs__panels">
        {tabs.map((tab) => (
          <div
            key={tab.id}
            id={`${prefix}-panel-${tab.id}`}
            role="tabpanel"
            aria-labelledby={`${prefix}-tab-${tab.id}`}
            className="tabs__panel"
            hidden={tab.id !== selected}
            tabIndex={0}
          >
            {children(tab.id)}
          </div>
        ))}
      </div>
    </div>
  );
}
