import { lazyByLocale, translate, type Locale, type MessageKey } from "@/i18n";

const NAME_KEYS = ["agentName1", "agentName2", "agentName3", "agentName4", "agentName5", "agentName6"] as const satisfies readonly MessageKey[];

/**
 * The seats' own names (ui-ux-v3 §3.1): a short, friendly name above the model, so a card says whose
 * it is at a glance and the model id can be long. One set per language (`agentName1..6` in the
 * dictionaries), the first four are the demo's (`AMBIENT_SEAT_NAMES`); a council has at most six seats.
 */
export const SEAT_AGENT_NAMES: Record<Locale, readonly string[]> = lazyByLocale((locale) => NAME_KEYS.map((key) => translate(locale, key)));

export function agentName(locale: Locale, seat: number): string {
  const names = SEAT_AGENT_NAMES[locale];
  return names[seat % names.length] ?? String(seat + 1);
}

/**
 * The model line for each seat. Two seats on the same model get "· 1" and "· 2" so the cards can be
 * told apart in words as well as by their glyph. An empty name stays empty (a seat with no model).
 */
export function modelLabels(names: readonly string[], count: number): string[] {
  const clean = Array.from({ length: count }, (_, seat) => names[seat]?.trim() ?? "");
  return clean.map((name, seat) => {
    if (name === "") return "";
    const same = clean.filter((other) => other === name).length;
    if (same < 2) return name;
    return `${name} · ${clean.slice(0, seat + 1).filter((other) => other === name).length}`;
  });
}
