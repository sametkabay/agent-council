import { useEffect, useRef, useState, type RefObject } from "react";

/** React is updated at most this often. Text that types at 32 characters a second needs no more. */
const FRAME_MS = 1000 / 30;
/** A gap longer than this (a throttled tab) is not played back: the clock resumes where it was. */
const MAX_STEP_MS = 250;

/** Whether the page is on screen: the tab is visible, and the observed element is in view. */
export function useOnScreen(target: RefObject<Element | null>): boolean {
  const [tabVisible, setTabVisible] = useState(() => globalThis.document?.visibilityState !== "hidden");
  const [inView, setInView] = useState(true);

  useEffect(() => {
    const update = () => setTabVisible(globalThis.document.visibilityState !== "hidden");
    globalThis.document.addEventListener("visibilitychange", update);
    return () => globalThis.document.removeEventListener("visibilitychange", update);
  }, []);

  useEffect(() => {
    const element = target.current;
    if (!element || typeof IntersectionObserver !== "function") return;
    const observer = new IntersectionObserver((entries) => {
      const last = entries.at(-1);
      if (last) setInView(last.isIntersecting);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [target]);

  return tabVisible && inView;
}

/**
 * One clock for the ambient demo (ui-ux-v2 §6.2): elapsed milliseconds, advanced from
 * `requestAnimationFrame` and published to React at 30 fps. Pausing freezes it; so does a hidden
 * tab or a stage scrolled out of view, and none of them lets time pile up for later.
 */
export function useAmbientClock({ paused, target }: { paused: boolean; target: RefObject<Element | null> }): number {
  const onScreen = useOnScreen(target);
  const running = !paused && onScreen;
  const [elapsed, setElapsed] = useState(0);
  const total = useRef(0);

  useEffect(() => {
    if (!running) return;
    let frame = 0;
    let last: number | null = null;
    let published = total.current;
    const tick = (now: number) => {
      if (last !== null) {
        total.current += Math.min(MAX_STEP_MS, Math.max(0, now - last));
        if (total.current - published >= FRAME_MS) {
          published = total.current;
          setElapsed(total.current);
        }
      }
      last = now;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [running]);

  return elapsed;
}
