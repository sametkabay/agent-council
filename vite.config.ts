import { writePagesManifest, writeSampleManifest } from "@zibby-run/app-kit/publish";
import { zibbyViteConfig } from "@zibby-run/app-kit/vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import { defineConfig } from "vite";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

// Extra host names `vite preview` accepts besides localhost (for example a LAN or VPN name).
// Comma-separated in PREVIEW_ALLOWED_HOSTS. Unset or empty keeps the Vite default.
const previewHosts = (process.env.PREVIEW_ALLOWED_HOSTS ?? "")
  .split(",")
  .map((host) => host.trim())
  .filter(Boolean);

/**
 * Zibby hosts the bundle under a per-app origin and under `/apps/<slug>/`. A service worker
 * that claims the origin or precaches with a Pages-relative base can break the shell (same
 * decision as Agent Arena's zibby line). PWA stays on `main` only.
 */
function zibbyManifestPlugin(): Plugin {
  return {
    name: "zibby-manifests",
    closeBundle() {
      const outDir = path.resolve(rootDir, "dist");
      writePagesManifest(outDir, [
        {
          slug: "sk-agent-council",
          title: "Agent Council",
          description:
            "Several models answer in parallel, score each other anonymously, and revise. Zibby holds the model keys and bills credits per call.",
          entry_fragment: "#",
        },
      ]);
      writeSampleManifest(outDir, {
        version: 1,
        requests: [
          {
            action: "council_answer",
            provider: "anthropic",
            model: "claude-haiku-4-5-20251001",
            payload: {
              model: "claude-haiku-4-5-20251001",
              max_tokens: 64,
              messages: [{ role: "user", content: "Say hello in one short sentence." }],
            },
          },
        ],
      });
    },
  };
}

export default defineConfig(({ command }) => {
  const base = command === "build" ? zibbyViteConfig.base : "/";
  return {
    base,
    plugins: [react(), zibbyManifestPlugin()],
    resolve: {
      alias: {
        "@": path.resolve(rootDir, "src"),
        // Unit tests never load the real virtual SW module (PWA is off on this line).
        "virtual:pwa-register": path.resolve(rootDir, "src/pwa/virtual-pwa-register-stub.ts"),
      },
    },
    build: {
      // 0 = never inline: Zibby requires every asset off the serving origin (CONTRACT.md §1).
      assetsInlineLimit: zibbyViteConfig.build.assetsInlineLimit,
    },
    server: {
      port: 5175,
    },
    preview: previewHosts.length > 0 ? { allowedHosts: previewHosts } : {},
  };
});
