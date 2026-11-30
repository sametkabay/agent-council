import { useCallback, useLayoutEffect, useRef, useState, type ReactElement } from "react";
import { shortenModelName } from "./modelName";

/** The shortest a fitted name gets: "q…xt". Below this the room is gone and the name is not readable anyway. */
const FIT_MIN_CHARS = 4;
/** A pixel or two of slack: canvas and layout measure the same text a hair apart. */
const SLACK_PX = 2;

interface SeatModelProps {
  /** The full model id; it is the tooltip. */
  model: string;
  /** The most characters it ever keeps. The room it really has can only make that fewer. */
  max: number;
  /** How much of the room the start keeps (see `shortenModelName`). */
  headShare?: number;
}

let canvas: CanvasRenderingContext2D | null | undefined;

/** The width of `text` in `font`, or `null` when there is no canvas to measure with (jsdom). */
function textWidth(text: string, font: string): number | null {
  if (canvas === undefined) {
    try {
      // jsdom has no canvas and logs a "not implemented" error when asked for one.
      canvas = /jsdom/i.test(navigator.userAgent) ? null : document.createElement("canvas").getContext("2d");
    } catch {
      canvas = null;
    }
  }
  if (!canvas) return null;
  canvas.font = font;
  return canvas.measureText(text).width;
}

/**
 * The room a model name has in its header: the width of `.seat-unit__who`, less the name when the two
 * share a row (the phone's stack layout), less the gap between them.
 */
function roomFor(element: HTMLElement): number {
  const who = element.parentElement;
  if (!who) return Number.POSITIVE_INFINITY;
  const style = getComputedStyle(who);
  let room = who.clientWidth - parseFloat(style.paddingLeft || "0") - parseFloat(style.paddingRight || "0");
  if (style.flexDirection !== "column") {
    for (const sibling of Array.from(who.children)) {
      if (sibling !== element) room -= (sibling as HTMLElement).offsetWidth + (parseFloat(style.columnGap) || 0);
    }
  }
  return room;
}

/**
 * A model name in a seat header. It is cut in the middle with "…" (K-0017 §3, `shortenModelName`) to the
 * width it really has: a long chip such as "Uzun düşünüyor · 45 sn" narrows the header, and the name
 * gives way to it rather than being clipped at its end (AGE-208). Until the box is measured, and where
 * nothing can be measured (jsdom), it keeps at most `max` characters.
 */
export function SeatModel({ model, max, headShare }: SeatModelProps): ReactElement {
  const element = useRef<HTMLSpanElement | null>(null);
  const [fitted, setFitted] = useState<{ model: string; limit: number } | null>(null);
  const limit = fitted !== null && fitted.model === model ? Math.min(max, fitted.limit) : max;

  const fit = useCallback(() => {
    const el = element.current;
    if (!el) return;
    const room = roomFor(el) - SLACK_PX;
    // The `font` shorthand reads back empty in some browsers; the longhands always come back.
    const computed = getComputedStyle(el);
    const font = `${computed.fontStyle} ${computed.fontWeight} ${computed.fontSize} ${computed.fontFamily}`;
    let best = FIT_MIN_CHARS;
    for (let chars = max; chars >= FIT_MIN_CHARS; chars -= 1) {
      const width = textWidth(shortenModelName(model, chars, headShare), font);
      if (width === null) return;
      if (width <= room) {
        best = chars;
        break;
      }
    }
    setFitted((previous) => (previous !== null && previous.model === model && previous.limit === best ? previous : { model, limit: best }));
  }, [model, max, headShare]);

  useLayoutEffect(() => {
    fit();
    const who = element.current?.parentElement;
    if (!who || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(who);
    // The chip's text changes ("Thinking" → "Still thinking · 20 s") without the header being resized by anything else.
    const chip = who.parentElement?.querySelector(".seat-unit__status");
    if (chip) observer.observe(chip);
    void document.fonts?.ready.then(fit);
    return () => observer.disconnect();
  }, [fit]);

  return (
    <span className="seat-unit__model" title={model} ref={element}>
      {shortenModelName(model, limit, headShare)}
    </span>
  );
}
