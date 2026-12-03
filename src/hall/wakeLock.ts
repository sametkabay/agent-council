/** The part of the Screen Wake Lock API used here. */
export interface WakeLockSentinelLike {
  release(): Promise<void>;
}
export interface WakeLockNavigator {
  wakeLock?: { request(type: "screen"): Promise<WakeLockSentinelLike> };
}

/**
 * Asks for a screen wake lock for the length of a run, where the browser has one. It helps against the
 * screen sleeping; it does not stop the user switching apps or tabs. The browser drops the lock when the
 * tab is hidden, so `reacquire` asks again when the tab is back. Never throws: no lock is no problem.
 */
export function holdWakeLock(nav: WakeLockNavigator | undefined = typeof navigator === "undefined" ? undefined : navigator): {
  reacquire(): void;
  release(): Promise<void>;
  /** True while a lock is held. */
  held(): boolean;
} {
  let sentinel: WakeLockSentinelLike | null = null;
  let released = false;
  let pending: Promise<void> | null = null;
  const request = (): Promise<void> => {
    if (nav?.wakeLock === undefined || released || sentinel !== null || pending !== null) return pending ?? Promise.resolve();
    pending = nav.wakeLock
      .request("screen")
      .then(async (lock) => {
        if (released) await lock.release().catch(() => undefined);
        else sentinel = lock;
      })
      .catch(() => undefined)
      .finally(() => {
        pending = null;
      });
    return pending;
  };
  void request();
  return {
    reacquire() {
      // A lock the browser dropped (tab hidden) is gone; one it kept is let go before the new one.
      const old = sentinel;
      sentinel = null;
      if (old) void old.release().catch(() => undefined);
      void request();
    },
    async release() {
      released = true;
      await pending;
      const lock = sentinel;
      sentinel = null;
      if (lock) await lock.release().catch(() => undefined);
    },
    held: () => sentinel !== null,
  };
}
