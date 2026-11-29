import { SkipForward, Square } from "lucide-react";
import type { ReactElement } from "react";
import { translate, type Locale, type MessageKey } from "@/i18n";
import { Button } from "@/ui/Button";

/**
 * The line under a live stage (ui-ux-v3 §4.3): the session's total status in one sentence, and "Skip
 * animation" at its right while a run is in progress. It only shortens what is drawn; the engine
 * never waits for it. On a phone it is a bar fixed to the bottom, 56 px tall.
 */
export function LiveStatusBar({
  locale,
  text,
  onSkip,
  stop,
}: {
  locale: Locale;
  text: string;
  onSkip?: (() => void) | undefined;
  /** A phone's Stop (a desktop has it in the run bar). */
  stop?: { stopping: boolean; onStop: () => void } | undefined;
}): ReactElement {
  const t = (key: MessageKey) => translate(locale, key);
  return (
    <div className="statusbar" role="group" aria-label={t("live_statusLabel")}>
      <p className="statusbar__text">{text}</p>
      {onSkip ? (
        <Button variant="ghost" size="sm" className="statusbar__skip" icon={<SkipForward size={16} aria-hidden="true" />} onClick={onSkip}>
          {t("runSkip")}
        </Button>
      ) : null}
      {stop ? (
        <Button variant="secondary" size="sm" className="statusbar__stop" icon={<Square size={16} aria-hidden="true" />} disabled={stop.stopping} loading={stop.stopping} onClick={stop.onStop}>
          {stop.stopping ? t("stop_stopping") : t("stop_button")}
        </Button>
      ) : null}
    </div>
  );
}
