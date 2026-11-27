import { useCallback, useMemo, useSyncExternalStore } from "react";
import { HISTORY_HASH, parseHash, settingsHash, type Route, type SettingsTab } from "./route.ts";

/** `history.state` marker for an overlay this app pushed, so closing can go back instead of forward. */
const OVERLAY_STATE = { agentCouncilOverlay: true } as const;
const ROUTE_EVENT = "agent-council:route";

function subscribe(onChange: () => void): () => void {
  globalThis.addEventListener("popstate", onChange);
  globalThis.addEventListener("hashchange", onChange);
  globalThis.addEventListener(ROUTE_EVENT, onChange);
  return () => {
    globalThis.removeEventListener("popstate", onChange);
    globalThis.removeEventListener("hashchange", onChange);
    globalThis.removeEventListener(ROUTE_EVENT, onChange);
  };
}

const currentHash = () => globalThis.location?.hash ?? "";
const notify = () => globalThis.dispatchEvent(new Event(ROUTE_EVENT));
const pushedByApp = () => (globalThis.history.state as { agentCouncilOverlay?: boolean } | null)?.agentCouncilOverlay === true;

export interface HashRoute {
  route: Route;
  /** Opens Settings. Pushes a history entry, so the phone's back button closes it. */
  openSettings: (tab?: SettingsTab, sub?: string | null) => void;
  /** Opens the History drawer (`#history`). Replaces Settings if that is open, so back closes whichever is on top. */
  openHistory: () => void;
  /** Switches the tab in place. The entry is replaced, so back still closes the dialog. */
  selectSettingsTab: (tab: SettingsTab) => void;
  /** Closes the overlay. Goes back when this app opened it, clears the hash when a link did. */
  closeOverlay: () => void;
}

export function useHashRoute(): HashRoute {
  const hash = useSyncExternalStore(subscribe, currentHash, () => "");
  const route = useMemo(() => parseHash(hash), [hash]);
  const open = route.settings !== null || route.history;

  const openSettings = useCallback(
    (tab: SettingsTab = "general", sub: string | null = null) => {
      const target = settingsHash(tab, sub);
      if (open) globalThis.history.replaceState(globalThis.history.state, "", target);
      else globalThis.history.pushState(OVERLAY_STATE, "", target);
      notify();
    },
    [open],
  );

  const openHistory = useCallback(() => {
    if (open) globalThis.history.replaceState(globalThis.history.state, "", HISTORY_HASH);
    else globalThis.history.pushState(OVERLAY_STATE, "", HISTORY_HASH);
    notify();
  }, [open]);

  const selectSettingsTab = useCallback((tab: SettingsTab) => {
    globalThis.history.replaceState(globalThis.history.state, "", settingsHash(tab));
    notify();
  }, []);

  const closeOverlay = useCallback(() => {
    const now = parseHash(currentHash());
    if (!now.settings && !now.history) return;
    if (pushedByApp()) {
      globalThis.history.back();
      return;
    }
    const { pathname, search } = globalThis.location;
    globalThis.history.replaceState(null, "", `${pathname}${search}`);
    notify();
  }, []);

  return { route, openSettings, openHistory, selectSettingsTab, closeOverlay };
}
