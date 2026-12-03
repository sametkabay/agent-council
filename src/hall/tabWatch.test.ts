import { describe, expect, it, vi } from "vitest";
import { createTabWatch, type PageTarget, type TabTarget } from "./tabWatch.ts";

function fakes(initial: DocumentVisibilityState = "visible") {
  const docListeners = new Set<() => void>();
  const pageListeners = new Set<() => void>();
  const doc: TabTarget & { state: DocumentVisibilityState } = {
    state: initial,
    get visibilityState() {
      return this.state;
    },
    addEventListener: (_t, l) => void docListeners.add(l),
    removeEventListener: (_t, l) => void docListeners.delete(l),
  };
  const page: PageTarget = {
    addEventListener: (_t, l) => void pageListeners.add(l),
    removeEventListener: (_t, l) => void pageListeners.delete(l),
  };
  const set = (state: DocumentVisibilityState) => {
    doc.state = state;
    docListeners.forEach((l) => l());
  };
  return { doc, page, set, leave: () => pageListeners.forEach((l) => l()), docListeners, pageListeners };
}

describe("tab watch", () => {
  it("reports hide, and a return after the minimum time away", () => {
    const f = fakes();
    let clock = 1000;
    const watch = createTabWatch({ doc: f.doc, page: f.page, now: () => clock });
    const hide = vi.fn();
    const resume = vi.fn();
    watch.onHide(hide);
    watch.onResume(resume);
    f.set("hidden");
    expect(hide).toHaveBeenCalledTimes(1);
    expect(watch.hiddenAt()).toBe(1000);
    clock = 61_000;
    f.set("visible");
    expect(resume).toHaveBeenCalledWith({ hiddenAt: 1000, awayMs: 60_000 });
    expect(watch.hiddenAt()).toBeNull();
  });

  it("ignores a glance shorter than the minimum", () => {
    const f = fakes();
    let clock = 0;
    const watch = createTabWatch({ doc: f.doc, page: f.page, now: () => clock });
    const resume = vi.fn();
    watch.onResume(resume);
    f.set("hidden");
    clock = 500;
    f.set("visible");
    expect(resume).not.toHaveBeenCalled();
  });

  it("flushes on pagehide and lets go of its listeners on dispose", () => {
    const f = fakes();
    const watch = createTabWatch({ doc: f.doc, page: f.page });
    const hide = vi.fn();
    watch.onHide(hide);
    f.leave();
    expect(hide).toHaveBeenCalledTimes(1);
    watch.dispose();
    expect(f.docListeners.size).toBe(0);
    expect(f.pageListeners.size).toBe(0);
  });
});
