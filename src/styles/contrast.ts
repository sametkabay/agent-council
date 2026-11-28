/** WCAG 2.2 contrast maths for the token record in `tokens.css`. Pure, no DOM. */

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** Parses `#rgb`, `#rrggbb`, `rgb(...)` and `rgba(...)`. Returns null for anything else. */
export function parseColor(value: string): Rgba | null {
  const text = value.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(text);
  if (hex) {
    const digits = hex[1] ?? "";
    const full = digits.length === 3 ? [...digits].map((d) => d + d).join("") : digits;
    return {
      r: Number.parseInt(full.slice(0, 2), 16),
      g: Number.parseInt(full.slice(2, 4), 16),
      b: Number.parseInt(full.slice(4, 6), 16),
      a: 1,
    };
  }
  const fn = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(text);
  if (fn) {
    return { r: Number(fn[1]), g: Number(fn[2]), b: Number(fn[3]), a: fn[4] === undefined ? 1 : Number(fn[4]) };
  }
  return null;
}

/** `top` laid over an opaque `bottom`. */
export function composite(top: Rgba, bottom: Rgba): Rgba {
  const mix = (t: number, b: number) => t * top.a + b * (1 - top.a);
  return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a: 1 };
}

function channel(value: number): number {
  const s = value / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function luminance(color: Rgba): number {
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

/** Contrast ratio of two opaque colours, 1 to 21. */
export function contrastRatio(a: Rgba, b: Rgba): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

export type Tokens = Record<string, string>;

/** Custom properties declared in the first rule whose selector list equals `selector`. */
export function readTokens(css: string, selector: string): Tokens {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ");
  const rule = new RegExp(`(?:^|})\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`).exec(stripped);
  const tokens: Tokens = {};
  for (const m of (rule?.[1] ?? "").matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) tokens[m[1] ?? ""] = (m[2] ?? "").trim();
  return tokens;
}

/** Foreground over background, both token names; a translucent background is laid over `base`. */
export function pairRatio(tokens: Tokens, fg: string, bg: string, base: string): number {
  const read = (name: string): Rgba => {
    const parsed = parseColor(tokens[name] ?? "");
    if (!parsed) throw new Error(`token ${name} is missing or not a colour`);
    return parsed;
  };
  const ground = read(base);
  const back = composite(read(bg), ground);
  const front = composite(read(fg), back);
  return contrastRatio(front, back);
}

export interface RecordPair {
  /** Key in the record table of `tokens.css` (the `@@id` placeholder, or the printed row). */
  id: string;
  fg: string;
  bg: string;
  /** Opaque token a translucent `bg` is laid over. */
  base: string;
  /** WCAG floor: 4.5 for text, 3 for the focus ring and graphics. */
  floor: number;
}

export const RECORD_PAIRS: readonly RecordPair[] = [
  { id: "text-bg", fg: "--c-text", bg: "--c-bg", base: "--c-bg", floor: 4.5 },
  { id: "text-surface", fg: "--c-text", bg: "--c-surface", base: "--c-surface", floor: 4.5 },
  { id: "text-surface-3", fg: "--c-text", bg: "--c-surface-3", base: "--c-surface", floor: 4.5 },
  { id: "muted-surface", fg: "--c-text-muted", bg: "--c-surface", base: "--c-surface", floor: 4.5 },
  { id: "muted-surface-3", fg: "--c-text-muted", bg: "--c-surface-3", base: "--c-surface", floor: 4.5 },
  { id: "subtle-surface", fg: "--c-text-subtle", bg: "--c-surface", base: "--c-surface", floor: 4.5 },
  { id: "subtle-surface-2", fg: "--c-text-subtle", bg: "--c-surface-2", base: "--c-surface", floor: 4.5 },
  { id: "onaccent-accent", fg: "--c-on-accent", bg: "--c-accent", base: "--c-surface", floor: 4.5 },
  { id: "onaccent-accent-hover", fg: "--c-on-accent", bg: "--c-accent-hover", base: "--c-surface", floor: 4.5 },
  { id: "accenttext-surface", fg: "--c-accent-text", bg: "--c-surface", base: "--c-surface", floor: 4.5 },
  { id: "accenttext-soft", fg: "--c-accent-text", bg: "--c-accent-soft", base: "--c-surface", floor: 4.5 },
  { id: "success-soft", fg: "--c-success", bg: "--c-success-soft", base: "--c-surface", floor: 4.5 },
  { id: "warning-soft", fg: "--c-warning", bg: "--c-warning-soft", base: "--c-surface", floor: 4.5 },
  { id: "danger-soft", fg: "--c-danger", bg: "--c-danger-soft", base: "--c-surface", floor: 4.5 },
  { id: "info-soft", fg: "--c-info", bg: "--c-info-soft", base: "--c-surface", floor: 4.5 },
  { id: "focus-bg", fg: "--c-focus", bg: "--c-bg", base: "--c-bg", floor: 3 },
  { id: "focus-surface", fg: "--c-focus", bg: "--c-surface", base: "--c-surface", floor: 3 },
  // v3 (ui-ux-v3 §2.1): text on an agent tint, and on the table's edge.
  { id: "text-agent-1-soft", fg: "--c-text", bg: "--c-agent-1-soft", base: "--c-surface", floor: 4.5 },
  { id: "text-agent-2-soft", fg: "--c-text", bg: "--c-agent-2-soft", base: "--c-surface", floor: 4.5 },
  { id: "text-agent-3-soft", fg: "--c-text", bg: "--c-agent-3-soft", base: "--c-surface", floor: 4.5 },
  { id: "text-agent-4-soft", fg: "--c-text", bg: "--c-agent-4-soft", base: "--c-surface", floor: 4.5 },
  { id: "text-agent-5-soft", fg: "--c-text", bg: "--c-agent-5-soft", base: "--c-surface", floor: 4.5 },
  { id: "text-agent-6-soft", fg: "--c-text", bg: "--c-agent-6-soft", base: "--c-surface", floor: 4.5 },
  { id: "text-table", fg: "--c-text", bg: "--table-ground", base: "--c-bg", floor: 4.5 },
  { id: "muted-table", fg: "--c-text-muted", bg: "--table-ground", base: "--c-bg", floor: 4.5 },
];

export const AGENT_TOKENS = ["--c-agent-1", "--c-agent-2", "--c-agent-3", "--c-agent-4", "--c-agent-5", "--c-agent-6"] as const;
export const AGENT_FLOOR = 3;

/** The weakest of the six agent colours on `--c-surface`. */
export function agentMinRatio(tokens: Tokens): number {
  return Math.min(...AGENT_TOKENS.map((token) => pairRatio(tokens, token, "--c-surface", "--c-surface")));
}

export const LIGHT_SELECTOR = ':root, html[data-theme="light"]';
export const DARK_SELECTOR = 'html[data-theme="dark"]';

/** `4.7:1`, the format of the record in `tokens.css`. */
export function formatRatio(ratio: number): string {
  return `${(Math.floor(ratio * 10) / 10).toFixed(1)}:1`;
}
