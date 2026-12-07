import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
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
    plugins: [
      react(),
      VitePWA({
        registerType: "prompt",
        // App code registers via `virtual:pwa-register` so the update banner can prompt.
        injectRegister: false,
        strategies: "generateSW",
        filename: "sw.js",
        manifestFilename: "manifest.webmanifest",
        includeAssets: [
          "icons/icon-192.png",
          "icons/icon-512.png",
          "icons/icon-maskable-512.png",
          "icons/apple-touch-icon.png",
        ],
        manifest: {
          name: "Agent Council",
          short_name: "Council",
          description: "Open-source browser council. Agents answer, score each other, and revise. No hosted backend.",
          start_url: "./",
          scope: "./",
          display: "standalone",
          background_color: "#12151C",
          theme_color: "#6250F0",
          icons: [
            { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
            { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
            {
              src: "icons/icon-maskable-512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "maskable",
            },
          ],
        },
        workbox: {
          // Precache same-origin build output only. No runtimeCaching: the SW must not touch
          // cross-origin provider traffic (LiteLLM, Ollama, OpenAI, …) or put keys in Cache Storage.
          cleanupOutdatedCaches: true,
          // Take control of the first visit so an offline reload can serve the shell. Updates still
          // wait for the prompt (`registerType: "prompt"`); skipWaiting stays off.
          clientsClaim: true,
          navigateFallback: "index.html",
          globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2,webmanifest}"],
          // Link-preview image for crawlers only; the app never loads it.
          globIgnores: ["social-preview.png"],
        },
        devOptions: {
          enabled: false,
        },
      }),
    ],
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
