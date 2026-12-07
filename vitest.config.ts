import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(rootDir, "src"),
      "virtual:pwa-register": path.resolve(rootDir, "src/pwa/virtual-pwa-register-stub.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
    // A busy GitHub runner can take more than the default 5s for a heavier file or a UI wait.
    testTimeout: process.env.CI ? 20_000 : 5_000,
    hookTimeout: process.env.CI ? 20_000 : 10_000,
    setupFiles: ["./vitest.setup.ts", "./src/testing/preloadLocales.ts"],
    coverage: {
      provider: "v8",
      include: [
        "src/core/**/*.ts",
        "src/providers-http/**/*.ts",
        "src/vault/**/*.ts",
        "src/models/**/*.ts",
        "src/storage/**/*.ts",
        "src/hall/*.ts",
        "src/inspector/*.{ts,tsx}",
        "src/replay/*.{ts,tsx}",
        "src/hall/Markdown.tsx",
        "src/hall/HallStage.tsx",
        "src/hall/glyphs.tsx",
        "src/i18n/*.ts",
        "src/localeLoader.ts",
        "src/prefs.ts",
        // UI v2 (WP1): primitives, the Settings dialog, and the contrast maths behind tokens.css.
        "src/ui/**/*.{ts,tsx}",
        "src/settings/*.tsx",
        "src/styles/contrast.ts",
      ],
      // `useStage.ts` is the thin React/matchMedia glue around the (tested) driver; the inspector
      // and replay hooks are the same kind of glue and run inside the component tests.
      exclude: ["src/**/*.test.{ts,tsx}", "src/**/index.ts", "src/core/golden/**", "src/hall/useStage.ts", "src/inspector/hooks.ts", "src/replay/useReplay.ts"],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
        statements: 80,
        // M1 gate: the protocol files must stay above 90.
        "src/core/engine.ts": { lines: 90, functions: 90, branches: 90, statements: 90 },
        "src/core/rank.ts": { lines: 90, functions: 90, branches: 90, statements: 90 },
        "src/core/parse.ts": { lines: 90, functions: 90, branches: 90, statements: 90 },
        // M2 gate: everything that touches a key or a provider reply.
        "src/providers-http/**": { lines: 90, functions: 90, branches: 85, statements: 90 },
        "src/vault/**": { lines: 90, functions: 90, branches: 90, statements: 90 },
        // WP2: the model library carries the key slots and the import/export rules.
        "src/models/**": { lines: 90, functions: 90, branches: 85, statements: 90 },
        "src/core/summary.ts": { lines: 90, functions: 90, branches: 90, statements: 90 },
        "src/core/config.ts": { lines: 90, functions: 90, branches: 90, statements: 90 },
      },
      reporter: ["text"],
    },
  },
});
