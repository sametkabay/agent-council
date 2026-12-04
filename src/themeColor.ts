import type { ResolvedTheme } from "@/prefs";

/** Matches `--c-bg` in `src/styles/tokens.css` for the browser chrome / status bar. */
export const THEME_COLORS = {
  light: "#f6f7fb",
  dark: "#0b0d12",
} as const;

/** Updates `<meta name="theme-color">` when present. Safe to call from the first-paint script. */
export function applyThemeColorMeta(
  doc: { querySelector?: Document["querySelector"] } | null | undefined,
  theme: ResolvedTheme,
): void {
  try {
    const meta = doc?.querySelector?.('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", THEME_COLORS[theme]);
  } catch {
    // Missing Document API (first-paint unit harness) or a locked meta node.
  }
}
