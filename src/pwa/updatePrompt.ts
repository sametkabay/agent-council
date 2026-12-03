/**
 * Pure copy helpers for the "new version available" prompt.
 * Reloading swaps the service worker and remounts the page; a live council run would be cut.
 */

export interface UpdatePromptCopy {
  title: string;
  body: string;
  reload: string;
  later: string;
}

export function buildUpdatePrompt(
  liveSession: boolean,
  t: (key: "pwaUpdateTitle" | "pwaUpdateBody" | "pwaUpdateBodyLive" | "pwaUpdateReload" | "pwaUpdateLater") => string,
): UpdatePromptCopy {
  return {
    title: t("pwaUpdateTitle"),
    body: liveSession ? t("pwaUpdateBodyLive") : t("pwaUpdateBody"),
    reload: t("pwaUpdateReload"),
    later: t("pwaUpdateLater"),
  };
}

/** A live run means accepting the update will end the council in this window. */
export function updateCutsLiveSession(liveSession: boolean): boolean {
  return liveSession;
}
