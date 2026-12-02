/**
 * Watches whether the tab is in view while a session runs.
 *
 * A hidden desktop tab can be throttled, frozen (Memory Saver) or lose its connections. All calls here are
 * `fetch` from the browser, so nothing server-side keeps them alive. This is the one place that notices
 * the tab going away and coming back. It cannot keep a call alive: on a phone the OS suspends the browser
 * and in-browser BYOK has no way around that (see the PR notes).
 */

export interface TabTarget {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
}

/** Page lifecycle events live on the window. */
export interface PageTarget {
  addEventListener(type: "pagehide", listener: () => void): void;
  removeEventListener(type: "pagehide", listener: () => void): void;
}

export interface TabAway {
  /** When the tab was hidden, epoch ms. */
  hiddenAt: number;
  /** How long it was hidden, ms. */
  awayMs: number;
}

export interface TabWatch {
  /** Called as the tab goes out of view or the page is being hidden. Flush what must survive. */
  onHide(listener: () => void): () => void;
  /** Called when the tab is back after being hidden at least `minAwayMs`. */
  onResume(listener: (away: TabAway) => void): () => void;
  /** `hiddenAt` while the tab is hidden, else `null`. */
  hiddenAt(): number | null;
  dispose(): void;
}

export function createTabWatch(options: {
  doc?: TabTarget;
  page?: PageTarget;
  now?: () => number;
  /** A shorter trip (a glance at another window) is not reported. Default 3 s. */
  minAwayMs?: number;
} = {}): TabWatch {
  const doc = options.doc ?? (typeof document === "undefined" ? undefined : document);
  const page = options.page ?? (typeof window === "undefined" ? undefined : (window as unknown as PageTarget));
  const now = options.now ?? Date.now;
  const minAwayMs = options.minAwayMs ?? 3000;
  const hideListeners = new Set<() => void>();
  const resumeListeners = new Set<(away: TabAway) => void>();
  let hidden: number | null = doc?.visibilityState === "hidden" ? now() : null;

  const hide = () => {
    if (hidden === null) hidden = now();
    for (const listener of [...hideListeners]) listener();
  };
  const change = () => {
    if (doc === undefined) return;
    if (doc.visibilityState === "hidden") {
      hide();
      return;
    }
    if (hidden === null) return;
    const hiddenAt = hidden;
    hidden = null;
    const awayMs = now() - hiddenAt;
    if (awayMs < minAwayMs) return;
    for (const listener of [...resumeListeners]) listener({ hiddenAt, awayMs });
  };
  const pagehide = () => {
    for (const listener of [...hideListeners]) listener();
  };
  doc?.addEventListener("visibilitychange", change);
  page?.addEventListener("pagehide", pagehide);

  return {
    onHide(listener) {
      hideListeners.add(listener);
      return () => void hideListeners.delete(listener);
    },
    onResume(listener) {
      resumeListeners.add(listener);
      return () => void resumeListeners.delete(listener);
    },
    hiddenAt: () => hidden,
    dispose() {
      doc?.removeEventListener("visibilitychange", change);
      page?.removeEventListener("pagehide", pagehide);
      hideListeners.clear();
      resumeListeners.clear();
    },
  };
}
