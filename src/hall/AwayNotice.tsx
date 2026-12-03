import { useEffect } from "react";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import type { MessageKey } from "@/i18n";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** How long the "calls are being retried" notice stays if the user does not dismiss it. */
export const AWAY_NOTICE_MS = 6_000;

/**
 * Shown after a return from a hidden tab only when a silent call was ended so it can be retried.
 * Hidden tabs cannot see a banner, so nothing is shown while the tab is away.
 */
export function AwayNotice({ t, onDismiss }: { t: T; onDismiss: () => void }) {
  useEffect(() => {
    const id = window.setTimeout(onDismiss, AWAY_NOTICE_MS);
    return () => window.clearTimeout(id);
  }, [onDismiss]);

  return (
    <div className="run-away-notice" data-testid="away-notice">
      <Banner
        tone="info"
        role="status"
        action={
          <Button type="button" size="sm" variant="ghost" onClick={onDismiss}>
            {t("awayDismiss")}
          </Button>
        }
      >
        {t("awayBack")}
      </Banner>
    </div>
  );
}
