import { CircleAlert, SkipForward, Square } from "lucide-react";
import type { ReactElement } from "react";
import { translate, type Locale, type MessageKey } from "@/i18n";
import { Button } from "@/ui/Button";

/**
 * The line under a live stage (ui-ux-v3 §4.3): the session's total status in one sentence, and "Skip
 * animation" at its right while a run is in progress. It only shortens what is drawn; the engine
 * never waits for it. On a phone it is a bar fixed to the bottom, 56 px tall.
 *
 * ui-ux-v4 §4.1: a failed seat is counted apart from the seats that finished, as a danger chip that takes
 * the reader to that seat; the seat the others are waiting for is named with its wait, and can be read.
 */
export function LiveStatusBar({
  locale,
  text,
  onSkip,
  stop,
  errors = 0,
  onErrors,
  slow,
}: {
  locale: Locale;
  text: string;
  onSkip?: (() => void) | undefined;
  /** A phone's Stop (a desktop has it in the run bar). */
  stop?: { stopping: boolean; onStop: () => void } | undefined;
  /** Seats that failed and have not recovered. Shown as a chip only when above zero. */
  errors?: number;
  onErrors?: (() => void) | undefined;
  /** The seat the others are waiting for: its line ("Waiting on Cedar · 0:15") and a way to read it. */
  slow?: { text: string; onRead: () => void } | undefined;
}): ReactElement {
  const t = (key: MessageKey, vars?: Record<string, string | number>) => translate(locale, key, vars);
  return (
    <div className="statusbar" role="group" aria-label={t("live_statusLabel")}>
      <p className="statusbar__text">{text}</p>
      {errors > 0 || slow ? (
        <span className="statusbar__alerts">
          {errors > 0 ? (
            <button type="button" className="statusbar__error" title={t("stage_errorChipTitle")} onClick={onErrors}>
              <CircleAlert size={14} strokeWidth={2} aria-hidden="true" />
              <span>{errors === 1 ? t("stage_errorCount_one") : t("stage_errorCount_other", { n: errors })}</span>
            </button>
          ) : null}
          {slow ? (
            <span className="statusbar__slow">
              <span className="statusbar__slow-text">{slow.text}</span>
              <Button variant="ghost" size="sm" className="statusbar__read" onClick={slow.onRead}>
                {t("stage_openReader")}
              </Button>
            </span>
          ) : null}
        </span>
      ) : null}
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
