/** Hash routes for overlays (ui-ux-v2 §2.1). No router library: this file is the whole grammar. */

export const SETTINGS_TABS = ["general", "models", "data", "about"] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

export interface SettingsRoute {
  tab: SettingsTab;
  /** `new` or a model id, below the Models tab (WP3). */
  sub: string | null;
}

export interface Route {
  /** The Settings dialog is open on this tab. */
  settings: SettingsRoute | null;
  /** The History drawer is open (`#history`). One overlay at a time: it and `settings` are never both set. */
  history: boolean;
}

export const HISTORY_HASH = "#history";

export function isSettingsTab(value: string | undefined): value is SettingsTab {
  return SETTINGS_TABS.some((tab) => tab === value);
}

/** `#settings/models/new` → `{ tab: "models", sub: "new" }`. A missing or unknown tab falls back to General. */
export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (parts[0] === "history") return { settings: null, history: true };
  if (parts[0] !== "settings") return { settings: null, history: false };
  const tab = isSettingsTab(parts[1]) ? parts[1] : "general";
  const sub = isSettingsTab(parts[1]) && parts[2] ? decodeURIComponent(parts[2]) : null;
  return { settings: { tab, sub }, history: false };
}

export function settingsHash(tab: SettingsTab, sub: string | null = null): string {
  return `#settings/${tab}${sub ? `/${encodeURIComponent(sub)}` : ""}`;
}
