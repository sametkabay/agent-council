import { vi } from "vitest";

/** jsdom has no `<dialog>.showModal()`. This gives it the open flag and the `close` event. */
export function installDialogPolyfill(): void {
  const proto = globalThis.HTMLDialogElement.prototype;
  proto.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  proto.close = function close(this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
}

export interface MediaController {
  /** Sets whether a query matches and tells its listeners. */
  set: (query: string, matches: boolean) => void;
}

/** A `matchMedia` whose answers a test changes at will. Unlisted queries do not match. */
export function installMatchMedia(initial: Record<string, boolean> = {}): MediaController {
  const state = new Map(Object.entries(initial));
  const listeners = new Map<string, Set<() => void>>();
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return state.get(query) ?? false;
    },
    media: query,
    addEventListener: (_type: string, listener: () => void) => {
      const set = listeners.get(query) ?? new Set();
      set.add(listener);
      listeners.set(query, set);
    },
    removeEventListener: (_type: string, listener: () => void) => listeners.get(query)?.delete(listener),
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }));
  return {
    set: (query, matches) => {
      state.set(query, matches);
      for (const listener of listeners.get(query) ?? []) listener();
    },
  };
}
