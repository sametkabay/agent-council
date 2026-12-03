import { describe, expect, it, vi } from "vitest";
import { holdWakeLock } from "./wakeLock.ts";

function nav() {
  const releases: Array<ReturnType<typeof vi.fn>> = [];
  const request = vi.fn(async () => {
    const release = vi.fn(async () => undefined);
    releases.push(release);
    return { release };
  });
  return { nav: { wakeLock: { request } }, request, releases };
}

describe("wake lock", () => {
  it("is requested for the run and released at the end", async () => {
    const n = nav();
    const lock = holdWakeLock(n.nav);
    await vi.waitFor(() => expect(lock.held()).toBe(true));
    expect(n.request).toHaveBeenCalledWith("screen");
    await lock.release();
    expect(n.releases[0]).toHaveBeenCalled();
    expect(lock.held()).toBe(false);
  });

  it("asks again when the tab is back, letting the old lock go", async () => {
    const n = nav();
    const lock = holdWakeLock(n.nav);
    await vi.waitFor(() => expect(lock.held()).toBe(true));
    lock.reacquire();
    await vi.waitFor(() => expect(n.request).toHaveBeenCalledTimes(2));
    expect(n.releases[0]).toHaveBeenCalled();
    await lock.release();
  });

  it("does nothing, and does not throw, where there is no Wake Lock or it is refused", async () => {
    const none = holdWakeLock({});
    expect(none.held()).toBe(false);
    await none.release();
    const refused = holdWakeLock({ wakeLock: { request: () => Promise.reject(new Error("denied")) } });
    await refused.release();
    expect(refused.held()).toBe(false);
  });

  it("lets go of a lock that arrives after the run ended", async () => {
    const n = nav();
    const lock = holdWakeLock(n.nav);
    await lock.release();
    expect(lock.held()).toBe(false);
    expect(n.releases[0]).toHaveBeenCalled();
  });
});
