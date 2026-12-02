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
 */
export function PwaNotices({ t, liveSession }: { t: T; liveSession: boolean }) {
  const online = useOnline();
  const { needRefresh, applyUpdate, dismiss } = usePwaUpdate();
  const update = buildUpdatePrompt(liveSession, t);

  return (
    <>
      {!online ? (
        <div className="storage-notice" data-testid="offline-banner">
          <Banner tone="warning" role="status" title={t("pwaOfflineTitle")}>
            {t("pwaOfflineBody")}
          </Banner>
        </div>
      ) : null}
      {needRefresh ? (
        <div className="storage-notice" data-testid="pwa-update-banner">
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
            {update.body}
          </Banner>
        </div>
      ) : null}
    </>
  );
}
