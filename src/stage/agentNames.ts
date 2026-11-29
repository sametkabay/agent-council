import type { Locale } from "@/i18n";

/**
 * The seats' own names (ui-ux-v3 §3.1): a short, friendly name above the model, so a card says whose
 * it is at a glance and the model id can be long. One set per language, the first four are the
 * demo's (`AMBIENT_SEAT_NAMES`); a council has at most six seats.
 */
export const SEAT_AGENT_NAMES: Record<Locale, readonly string[]> = {
  en: ["Amber", "Birch", "Cedar", "Dune", "Coral", "Moss"],
  tr: ["Kehribar", "Huş", "Sedir", "Kum", "Mercan", "Yosun"],
};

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
