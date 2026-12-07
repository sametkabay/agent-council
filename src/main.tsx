import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "@/App";
import { loadLocale } from "@/localeLoader";
import { loadPrefs } from "@/prefs";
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

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");

// A saved language other than English is a small chunk: wait for it, so the first paint is already in
// that language. English is in the main bundle and is ready at once. If the chunk cannot be fetched
// the app opens in English.
const { locale } = loadPrefs(globalThis.localStorage);
loadLocale(locale)
  .catch(() => undefined)
  .then(() => {
    createRoot(root).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  });
