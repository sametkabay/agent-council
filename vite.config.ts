import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { resolveBase } from "./vite.base.ts";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

// Extra host names `vite preview` accepts besides localhost (for example a LAN or VPN name).
// Comma-separated in PREVIEW_ALLOWED_HOSTS. Unset or empty keeps the Vite default.
const previewHosts = (process.env.PREVIEW_ALLOWED_HOSTS ?? "")
  .split(",")
  .map((host) => host.trim())
  .filter(Boolean);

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
    preview: previewHosts.length > 0 ? { allowedHosts: previewHosts } : {},
  };
});
