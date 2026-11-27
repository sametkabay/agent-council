import { Server } from "lucide-react";
import type { ProviderId } from "@/core/config";
import type { MessageKey } from "@/i18n";
import { PROVIDER_LIST, PROVIDERS } from "@/providers-http";
import { Badge } from "@/ui/Badge.tsx";
import { cx } from "@/ui/cx.ts";
import { providerName } from "./providerName.ts";

type T = (key: MessageKey) => string;

/** A neutral two-letter badge. No brand logos: they carry trademark and weight. A custom endpoint gets a server icon. */
export function ProviderBadge({ provider, size = "md" }: { provider: ProviderId; size?: "md" | "lg" }) {
  const info = PROVIDERS[provider];
  return (
    <span className={cx("prov-badge", `prov-badge--${size}`)} aria-hidden="true">
      {info.custom ? <Server size={size === "lg" ? 22 : 18} strokeWidth={1.75} /> : info.monogram}
    </span>
  );
}

/** Step one of adding a model: pick the provider. Three columns on a desktop, two on a phone. */
export function ProviderGrid({ t, onPick }: { t: T; onPick: (provider: ProviderId) => void }) {
  return (
    <div className="prov-grid-wrap">
      <ul className="prov-grid">
        {PROVIDER_LIST.map((info) => (
          <li key={info.id}>
            <button type="button" className={cx("prov-card", info.custom && "prov-card--custom")} onClick={() => onPick(info.id)}>
              <ProviderBadge provider={info.id} size="lg" />
              <span className="prov-card__text">
                <span className="prov-card__name">
                  {providerName(info.id, t)}
                  {info.experimental ? <Badge tone="warning">{t("provExperimental")}</Badge> : null}
                </span>
                <span className="prov-card__sub">{t(`provSub_${info.id}`)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="note">{t("provExperimentalNote")}</p>
    </div>
  );
}
