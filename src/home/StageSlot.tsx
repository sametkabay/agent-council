import { Suspense, useCallback, useLayoutEffect, useRef, type ReactNode } from "react";

/**
 * Holds the height of the stage's place while the real stage replaces its skeleton. WebKit lowers
 * the scroll offset by the height of a block that is removed above the viewport and does not
 * give it back when the new block is inserted, so a reader who had scrolled down to the form
 * found the page moved by itself (AGE-96). The skeleton has the stage's proportions, so the slot
 * keeps its height for one frame and then lets go.
 */
export function StageSlot({ fallback, children }: { fallback: ReactNode; children: ReactNode }) {
  const slot = useRef<HTMLDivElement>(null);
  // The ref of the slot is set after the effects of its children, so the children get functions
  // that look at it when they are called.
  const hold = useCallback(() => {
    const element = slot.current;
    if (element?.isConnected) element.style.minHeight = `${element.offsetHeight}px`;
  }, []);
  const release = useCallback(() => {
    if (slot.current) slot.current.style.minHeight = "";
  }, []);
  return (
    <div ref={slot} className="stage-slot">
      <Suspense fallback={<Holding hold={hold}>{fallback}</Holding>}>
        <Release release={release} />
        {children}
      </Suspense>
    </div>
  );
}

/** The fallback. Just before it goes, the slot is pinned at the height it has. */
function Holding({ hold, children }: { hold: () => void; children: ReactNode }) {
  useLayoutEffect(() => hold, [hold]);
  return children;
}

/** Mounts with the real stage; one frame later the slot is free to take the stage's own height. */
function Release({ release }: { release: () => void }) {
  useLayoutEffect(() => {
    const frame = globalThis.requestAnimationFrame(release);
    return () => globalThis.cancelAnimationFrame(frame);
  }, [release]);
  return null;
}
