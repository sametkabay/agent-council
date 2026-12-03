import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import type { MessageKey } from "@/i18n";
import { buildUpdatePrompt } from "./updatePrompt.ts";
import { useOnline } from "./useOnline.ts";
import { usePwaUpdate } from "./usePwaUpdate.ts";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/**
 * Offline status strip and the "new version" prompt. Offline never blocks a model call;
 * loopback providers can still answer when the browser reports offline.
 *
 * On running/replay, notices float over the shell so the stage height is unchanged.
 * On setup they stay in flow but share one compact stack.
 */
export function PwaNotices({
  t,
  liveSession,
  overlay,
}: {
  t: T;
  liveSession: boolean;
  /** Fixed under the top bar (running / replay) so the hall is not clipped. */
  overlay?: boolean;
}) {
  const online = useOnline();
  const { needRefresh, applyUpdate, dismiss } = usePwaUpdate();
  const update = buildUpdatePrompt(liveSession, t);

  if (online && !needRefresh) return null;

  return (
    <div
      className={overlay ? "pwa-notices pwa-notices--overlay" : "pwa-notices pwa-notices--inline"}
      data-testid="pwa-notices"
    >
      {!online ? (
        <div className="pwa-notice" data-testid="offline-banner">
          <Banner tone="warning" role="status" title={t("pwaOfflineTitle")}>
            {overlay ? null : t("pwaOfflineBody")}
          </Banner>
        </div>
      ) : null}
      {needRefresh ? (
        <div className="pwa-notice" data-testid="pwa-update-banner">
          <Banner
            tone="info"
            role="status"
            title={update.title}
            action={
              <div className="pwa-update-actions">
                <Button type="button" size="sm" variant="primary" onClick={applyUpdate}>
                  {update.reload}
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={dismiss}>
                  {update.later}
                </Button>
              </div>
            }
          >
            {overlay && !liveSession ? null : update.body}
          </Banner>
        </div>
      ) : null}
    </div>
  );
}
