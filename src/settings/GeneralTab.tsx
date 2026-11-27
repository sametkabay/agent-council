import { Globe, Monitor, Moon, Sun } from "lucide-react";
import type { ReactNode } from "react";
import type { MessageKey } from "@/i18n";
import type { MotionPref, Prefs, Theme } from "@/prefs";
import type { Locale } from "@/i18n";
import { Segmented } from "@/ui/Segmented.tsx";
import { Switch } from "@/ui/Switch.tsx";

function Row({ title, help, children }: { title: string; help: string; children: ReactNode }) {
  return (
    <section className="settings-row">
      <div className="settings-row__text">
        <h3 className="settings-row__title">{title}</h3>
        <p className="settings-row__help">{help}</p>
      </div>
      <div className="settings-row__control">{children}</div>
    </section>
  );
}

/** Language, theme, motion and shortcuts. Every change applies at once; there is no Save button. */
export function GeneralTab({
  t,
  prefs,
  onChange,
}: {
  t: (key: MessageKey) => string;
  prefs: Prefs;
  onChange: (patch: Partial<Prefs>) => void;
}) {
  return (
    <div className="settings-general">
      <Row title={t("genLanguage")} help={t("genLanguageHelp")}>
        <Segmented<Locale>
          label={t("genLanguage")}
          value={prefs.locale}
          onChange={(locale) => onChange({ locale })}
          options={[
            { value: "tr", label: t("langTr"), icon: <Globe size={16} strokeWidth={1.75} /> },
            { value: "en", label: t("langEn"), icon: <Globe size={16} strokeWidth={1.75} /> },
          ]}
        />
      </Row>
      <Row title={t("genTheme")} help={t("genThemeHelp")}>
        <Segmented<Theme>
          label={t("genTheme")}
          value={prefs.theme}
          onChange={(theme) => onChange({ theme })}
          options={[
            { value: "light", label: t("themeLight"), icon: <Sun size={16} strokeWidth={1.75} /> },
            { value: "dark", label: t("themeDark"), icon: <Moon size={16} strokeWidth={1.75} /> },
            { value: "system", label: t("themeSystem"), icon: <Monitor size={16} strokeWidth={1.75} /> },
          ]}
        />
      </Row>
      <Row title={t("genMotion")} help={t("genMotionHelp")}>
        <Segmented<MotionPref>
          label={t("genMotion")}
          value={prefs.motion}
          onChange={(motion) => onChange({ motion })}
          options={[
            { value: "system", label: t("motionSystem") },
            { value: "reduce", label: t("motionReduce") },
          ]}
        />
      </Row>
      <section className="settings-row settings-row--switch">
        <Switch
          checked={prefs.shortcuts}
          onChange={(shortcuts) => onChange({ shortcuts })}
          label={t("genShortcuts")}
          description={t("genShortcutsHelp")}
        />
      </section>
    </div>
  );
}
