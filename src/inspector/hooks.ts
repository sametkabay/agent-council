import { useCallback, useEffect, useId, useState } from "react";
import { translate, type Locale, type MessageKey } from "@/i18n";
import type { Translate } from "./format";

export function useTranslate(locale: Locale): Translate {
  return useCallback((key: MessageKey, vars?: Record<string, string | number>) => translate(locale, key, vars), [locale]);
}

/** A media query as state. `false` where `matchMedia` does not exist (tests, old browsers). */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => globalThis.matchMedia?.(query).matches ?? false);
  useEffect(() => {
    const media = globalThis.matchMedia?.(query);
    if (!media) return;
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}

export function useUniqueId(prefix: string): string {
  return `${prefix}-${useId().replace(/:/g, "")}`;
}
