import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { installHostBridge, setMockLoader } from "@zibby-run/app-kit";
import App from "@/App";
import "@/styles/tokens.css";
import "@/styles/fonts.css";
import "@/styles/global.css";
import "@/styles/ui.css";
import "@/styles/models.css";
import "@/styles/composer.css";
import "@/styles/hall.css";
import "@/styles/result.css";
import "@/styles/stage.css";
import "@/styles/ambient.css";
import "@/styles/inspector.css";
import "@/styles/history.css";

const runtime = window as unknown as { __zibbyAiMock?: unknown };
const mockRequested =
  import.meta.env.DEV || runtime.__zibbyAiMock === true || (runtime.__zibbyAiMock !== undefined && typeof runtime.__zibbyAiMock === "object");

if (mockRequested) {
  // Dev preview and e2e (via `window.__zibbyAiMock`) use the kit mock; production on Zibby does not.
  setMockLoader(() => import("./zibbyMock").then((m) => m.mockStreamZibbyAi));
  if (runtime.__zibbyAiMock === undefined) runtime.__zibbyAiMock = true;
  if (window.parent === window) {
    void import("@zibby-run/app-kit/mock").then((m) => m.installMockHostBridge());
  } else {
    installHostBridge();
  }
} else {
  installHostBridge();
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
