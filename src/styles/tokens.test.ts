import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  AGENT_FLOOR,
  agentMinRatio,
  composite,
  contrastRatio,
  DARK_SELECTOR,
  formatRatio,
  LIGHT_SELECTOR,
  pairRatio,
  parseColor,
  readTokens,
  RECORD_PAIRS,
} from "./contrast.ts";

const css = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "tokens.css"), "utf8");
const themes = { light: readTokens(css, LIGHT_SELECTOR), dark: readTokens(css, DARK_SELECTOR) } as const;

describe("contrast maths", () => {
  it("matches the WCAG reference values", () => {
    const black = parseColor("#000");
    const white = parseColor("#ffffff");
    expect(black && white && contrastRatio(black, white)).toBeCloseTo(21, 5);
    expect(white && contrastRatio(white, white)).toBeCloseTo(1, 5);
    // #767676 on white is the classic 4.54:1.
    const grey = parseColor("rgb(118, 118, 118)");
    expect(white && grey && contrastRatio(grey, white)).toBeCloseTo(4.54, 2);
  });

  it("lays a translucent colour over its ground", () => {
    const half = parseColor("rgba(0, 0, 0, 0.5)");
    const white = parseColor("#fff");
    expect(half && white && composite(half, white)).toEqual({ r: 127.5, g: 127.5, b: 127.5, a: 1 });
  });

  it("rejects what it cannot read", () => {
    expect(parseColor("hsl(0 0% 0%)")).toBeNull();
    expect(parseColor("var(--x)")).toBeNull();
    expect(parseColor("#12")).toBeNull();
  });

  it("reads a rule by its selector list and ignores comments", () => {
    const sample = '/* --x: red; */ :root, html[data-theme="light"] { --a: #fff; --b: 1px; } html[data-theme="dark"] { --a: #000; }';
    expect(readTokens(sample, LIGHT_SELECTOR)).toEqual({ "--a": "#fff", "--b": "1px" });
    expect(readTokens(sample, DARK_SELECTOR)).toEqual({ "--a": "#000" });
    expect(readTokens(sample, "html.none")).toEqual({});
  });

  it("names a missing token instead of guessing", () => {
    expect(() => pairRatio({}, "--c-text", "--c-bg", "--c-bg")).toThrow(/token --c-bg is missing/);
  });
});

describe("tokens.css contrast record", () => {
  for (const [name, tokens] of Object.entries(themes)) {
    it(`${name}: every text pair clears 4.5:1 and the focus ring and agent colours 3:1`, () => {
      for (const pair of RECORD_PAIRS) {
        expect(pairRatio(tokens, pair.fg, pair.bg, pair.base), `${pair.fg} on ${pair.bg}`).toBeGreaterThanOrEqual(pair.floor);
      }
      expect(agentMinRatio(tokens)).toBeGreaterThanOrEqual(AGENT_FLOOR);
    });
  }

  it("the table at the top of the file states what is measured today", () => {
    const header = /\/\*[\s\S]*?\*\//.exec(css)?.[0] ?? "";
    const stated = [...header.matchAll(/(\d+\.\d:1)\s+(\d+\.\d:1)/g)].map((m) => [m[1], m[2]]);
    const measured = [
      ...RECORD_PAIRS.map((p) => [pairRatio(themes.light, p.fg, p.bg, p.base), pairRatio(themes.dark, p.fg, p.bg, p.base)] as const),
      [agentMinRatio(themes.light), agentMinRatio(themes.dark)] as const,
    ].map(([light, dark]) => [formatRatio(light), formatRatio(dark)]);
    expect(stated).toEqual(measured);
  });

  it("both themes define the same tokens", () => {
    expect(Object.keys(themes.dark).sort()).toEqual(Object.keys(themes.light).sort());
  });
});

/** Every file under `dir` with one of the extensions. */
function filesUnder(dir: string, extensions: readonly string[]): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return filesUnder(full, extensions);
    return extensions.some((extension) => name.endsWith(extension)) ? [full] : [];
  });
}

describe("old token names (removed in WP6)", () => {
  const OLD = [
    "c-raised", "c-paper", "c-table", "c-table-rim", "c-seat-bg", "c-ink", "c-ink-soft", "c-line", "c-line-soft",
    "c-ok", "c-warn", "c-neutral", "c-error", "c-diff-add-ink", "c-diff-del-ink", "c-hit-bg", "c-redact-bg",
    "c-row-hover", "c-row-current", "c-future-bg", "font-display",
  ];
  const pattern = new RegExp(`--(${OLD.join("|")})(?![\\w-])`);
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

  it("no stylesheet or component reads or defines one", () => {
    const hits = [...filesUnder(root, [".css", ".ts", ".tsx"]), path.resolve(root, "../index.html")]
      .filter((file) => !file.endsWith("tokens.test.ts"))
      .filter((file) => pattern.test(readFileSync(file, "utf8")));
    expect(hits).toEqual([]);
  });
});
