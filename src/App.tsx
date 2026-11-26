import { useState } from "react";
import { CouncilHall } from "@/hall/CouncilHall";
import { InspectorPanel } from "@/inspector/InspectorPanel";
import { ReplayView } from "@/replay/ReplayView";
import { messages, type Locale } from "@/i18n";
import { LIMITS } from "@/core/types";

export default function App() {
  const [locale, setLocale] = useState<Locale>("en");
  const [theme, setTheme] = useState<"light" | "dark">("dark");
  const copy = messages[locale];
  return (
    <div className="app" data-theme={theme}>
      <header className="topbar">
        <div>
          <p className="eyebrow">{copy.eyebrow}</p>
          <h1>{copy.title}</h1>
        </div>
        <div className="controls">
          <button type="button" onClick={() => setLocale(locale === "en" ? "tr" : "en")}>
            {locale === "en" ? "TR" : "EN"}
          </button>
          <button type="button" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
            {theme === "dark" ? copy.light : copy.dark}
          </button>
        </div>
      </header>
      <main>
        <CouncilHall agentCount={LIMITS.defaultAgents} caption={copy.hall} />
        <section className="panel">
          <h2>{copy.setup}</h2>
          <p>{copy.lead}</p>
          <ul>
            <li>{copy.agents}</li>
            <li>{copy.rounds}</li>
            <li>{copy.hakem}</li>
          </ul>
          <p className="note">{copy.byok}</p>
        </section>
        <InspectorPanel title={copy.inspector} body={copy.inspectorBody} />
        <ReplayView title={copy.replay} body={copy.replayBody} />
      </main>
    </div>
  );
}
