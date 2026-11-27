import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { resolveBase } from "./vite.base.ts";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ command }) => {
  const base = resolveBase(command, process.env.BASE_PATH);
  return {
    base,
    plugins: [react()],
    resolve: {
      alias: {
        "@": path.resolve(rootDir, "src"),
      },
    },
    build: {
      // The Turkish font subsets are under the 4 KB inline limit; keep them as files so a
      // page without ğ ş İ never downloads them, instead of carrying them as base64 in the CSS.
      assetsInlineLimit: (file: string) => (file.endsWith(".woff2") ? false : undefined),
    },
    server: {
      port: 5175,
    },
    // Tailscale preview: `npm run build && npm run preview` answers to the Mac mini's host names.
    preview: {
      allowedHosts: ["sk-mac-mini", "sk-mac-mini.local"],
    },
  };
});
