import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(rootDir, "src"),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: [
        "src/core/**/*.ts",
        "src/providers-http/**/*.ts",
        "src/vault/**/*.ts",
        "src/storage/**/*.ts",
        "src/hall/*.ts",
        "src/hall/Markdown.tsx",
        "src/i18n.ts",
        "src/prefs.ts",
      ],
      exclude: ["src/**/*.test.ts", "src/**/index.ts", "src/core/golden/**"],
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
        "src/core/summary.ts": { lines: 90, functions: 90, branches: 90, statements: 90 },
        "src/core/config.ts": { lines: 90, functions: 90, branches: 90, statements: 90 },
      },
      reporter: ["text"],
    },
  },
});
