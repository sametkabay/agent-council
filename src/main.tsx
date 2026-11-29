import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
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

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
