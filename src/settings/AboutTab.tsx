import { Play } from "lucide-react";
import { version } from "../../package.json";
import type { MessageKey } from "@/i18n";
import { Button } from "@/ui/Button.tsx";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** Settings → About (ui-ux-v2 §4.5): what this is, where keys live, and the demo. No outside links. */
export function AboutTab({ t, onWatchDemo }: { t: T; onWatchDemo: () => void }) {
  return (
    <div className="about-tab">
      <h3 className="about-tab__title">{t("title")}</h3>
      <p>{t("aboutIntro")}</p>
      <ul className="about-tab__list">
        <li>{t("aboutOpen")}</li>
        <li>{t("aboutNoBackend")}</li>
        <li>{t("aboutKeys")}</li>
        <li>{t("aboutTwoAccounts")}</li>
      </ul>
      <div className="about-tab__actions">
        <Button variant="secondary" icon={<Play size={18} strokeWidth={1.75} />} onClick={onWatchDemo}>
          {t("aboutDemo")}
        </Button>
      </div>
      <p className="note" data-testid="app-version">
        {t("aboutVersion", { version })}
      </p>
    </div>
  );
}
