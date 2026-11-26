/**
 * Seat 1…6 → fixed glyph and colour. Colour is never the only carrier of meaning: every chip,
 * card and announcement writes the glyph next to the name. Glyphs are drawn as shapes, not text,
 * so they look the same on every platform.
 */
export const GLYPH_CHARS = ["●", "▲", "■", "◆", "★", "⬟"] as const;

export function glyphChar(seat: number): string {
  return GLYPH_CHARS[seat % GLYPH_CHARS.length] ?? "●";
}

export function agentColor(seat: number): string {
  return `var(--c-agent-${(seat % 6) + 1})`;
}
