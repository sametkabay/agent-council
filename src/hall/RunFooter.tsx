import { FastForward } from "lucide-react";
import type { ReactElement } from "react";
import { translate, type Locale, type MessageKey } from "@/i18n";
import { Button } from "@/ui/Button";
import { formatElapsed } from "./useElapsed";

/**
 * The line under the stage: round, phase and calls on the left, the elapsed time and "skip the
 * animation" on the right. "Skip" only shortens what is drawn; the engine never waits for it.
 */
export function RunFooter({
  locale,
  text,
  elapsedMs,
  onSkip,
}: {
  locale: Locale;
  text: string;
  /** Live run only. */
  elapsedMs?: number;
  onSkip?: (() => void) | undefined;
}): ReactElement {
  const t = (key: MessageKey) => translate(locale, key);
  return (
    <div className="rf">
      <p className="rp-strip">{text}</p>
      <span className="rf-end">
        {elapsedMs !== undefined ? <span className="rf-elapsed">{formatElapsed(elapsedMs)}</span> : null}
        {onSkip ? (
          <Button variant="ghost" size="sm" icon={<FastForward size={14} aria-hidden="true" />} onClick={onSkip}>
            {t("runSkip")}
          </Button>
        ) : null}
      </span>
    </div>
  );
}
