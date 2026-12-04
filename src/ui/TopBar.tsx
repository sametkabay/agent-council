import { hostNavigate, isEmbedded, ZIBBY_CREDITS_PATH } from "@zibby-run/app-kit";
import { useCreditBalance } from "@zibby-run/app-kit/react";
import { History, Plus, Settings2 } from "lucide-react";
import { Button, IconButton } from "./Button.tsx";
import { LogoMark } from "./LogoMark.tsx";
import { StarButton } from "./StarButton.tsx";
import { Tooltip } from "./Tooltip.tsx";
import type { Locale, MessageKey } from "@/i18n";

type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

/**
 * The 56 px glass bar (ui-ux-v2 §2.2): logo, GitHub star, Zibby credits, History, Settings, New session.
 * Language and theme live in Settings → General, not here.
 */
export function TopBar({
  t,
  locale,
  onHome,
  onNew,
  onHistory,
  onSettings,
  busy,
  needsModel = false,
  halo = false,
}: {
  t: Translate;
  locale: Locale;
  onHome: () => void;
  onNew: () => void;
  onHistory: () => void;
  onSettings: () => void;
  /** A session is running: History and New session wait. */
  busy: boolean;
  /** No model yet (the ambient home): "New session" is a secondary button that leads to Models. */
  needsModel?: boolean;
  /** The first model was just saved: "New session" glows once. */
  halo?: boolean;
}) {
  const credits = useCreditBalance();
  return (
    <header className="topbar glass">
      <button type="button" className="topbar__logo" aria-label={t("navHome")} onClick={onHome}>
        <LogoMark />
        <span className="topbar__name">{t("title")}</span>
      </button>
      <div className="topbar__actions">
        <StarButton t={t} locale={locale} />
        <Button
          className="topbar__credits"
          variant="ghost"
          size="sm"
          type="button"
          onClick={() => {
            if (isEmbedded()) hostNavigate(ZIBBY_CREDITS_PATH);
          }}
        >
          {credits == null ? t("credits") : t("creditsCount", { count: credits })}
        </Button>
        <IconButton label={t("navHistory")} icon={<History size={20} strokeWidth={1.75} />} disabled={busy} onClick={onHistory} />
        <IconButton
          label={t("settings")}
          icon={<Settings2 size={20} strokeWidth={1.75} />}
          aria-keyshortcuts="Control+, Meta+,"
          tooltipAlign="end"
          onClick={onSettings}
        />
        {busy ? (
          <Tooltip label={t("navBusyStop")} align="end">
            <Button className="topbar__new" variant="primary" icon={<Plus size={18} strokeWidth={1.75} />} disabled>
              {t("navNew")}
            </Button>
          </Tooltip>
        ) : needsModel ? (
          // Secondary, not primary: on the ambient home the welcome card's "Add a model" is the one
          // primary action (ui-ux-v3 §4.1, B14). It still works: it leads to Models and says why.
          <Tooltip label={t("navNewNeedsModel")} align="end">
            <Button className="topbar__new" variant="secondary" icon={<Plus size={18} strokeWidth={1.75} />} data-needs-model="true" onClick={onNew}>
              {t("navNew")}
            </Button>
          </Tooltip>
        ) : (
          <Button
            className="topbar__new"
            variant="primary"
            icon={<Plus size={18} strokeWidth={1.75} />}
            data-halo={halo ? "true" : undefined}
            onClick={onNew}
          >
            {t("navNew")}
          </Button>
        )}
      </div>
    </header>
  );
}
