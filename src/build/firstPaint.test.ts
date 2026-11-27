import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { applyPrefs, loadPrefs, PREFS_KEY, type PrefsRoot } from "../prefs.ts";

const html = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../index.html"), "utf8");
const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? "";

interface Env {
  stored: string | null;
  prefersDark: boolean;
  language?: string;
  brokenStorage?: boolean;
  noMatchMedia?: boolean;
}

/** Runs the inline first-paint script against a fake page. */
function runFirstPaint(env: Env): PrefsRoot {
  const root: PrefsRoot = { lang: "en", dataset: {} };
  vm.runInNewContext(script, {
    document: { documentElement: root },
    localStorage: {
      getItem: () => {
        if (env.brokenStorage) throw new Error("denied");
        return env.stored;
      },
    },
    window: {
      matchMedia: () => {
        if (env.noMatchMedia) throw new Error("unsupported");
        return { matches: env.prefersDark };
      },
    },
    navigator: { language: env.language ?? "en-US" },
    JSON,
    String,
  });
  return root;
}

describe("index.html first-paint script", () => {
  it("exists inline", () => {
    expect(script).toContain("agent-council:prefs");
  });

  it("paints the same attributes as applyPrefs for every stored pick and OS theme", () => {
    const stored = [
      null,
      "not json",
      "null",
      JSON.stringify({ locale: "tr", theme: "light" }),
      JSON.stringify({ locale: "en", theme: "dark" }),
      JSON.stringify({ locale: "tr", theme: "system", motion: "reduce", shortcuts: false }),
      JSON.stringify({ theme: "bogus", motion: "bogus" }),
    ];
    for (const value of stored) {
      for (const prefersDark of [true, false]) {
        for (const language of ["en-US", "tr-TR"]) {
          const painted = runFirstPaint({ stored: value, prefersDark, language });
          const expected: PrefsRoot = { lang: "", dataset: {} };
          const memory = { getItem: (key: string) => (key === PREFS_KEY ? value : null), setItem: () => {} };
          applyPrefs(expected, loadPrefs(memory, language), prefersDark);
          expect(painted.dataset, `${value} dark=${prefersDark} ${language}`).toEqual(expected.dataset);
          expect(painted.lang).toBe(expected.lang);
        }
      }
    }
  });

  it("follows the OS when nothing is stored, so a dark OS never flashes light", () => {
    expect(runFirstPaint({ stored: null, prefersDark: true }).dataset.theme).toBe("dark");
    expect(runFirstPaint({ stored: null, prefersDark: false }).dataset.theme).toBe("light");
  });

  it("survives a storage that throws and a browser without matchMedia", () => {
    expect(runFirstPaint({ stored: null, prefersDark: true, brokenStorage: true }).dataset.theme).toBe("dark");
    expect(runFirstPaint({ stored: null, prefersDark: true, noMatchMedia: true }).dataset.theme).toBe("light");
  });
});
