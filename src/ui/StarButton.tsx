import { Star } from "lucide-react";
import { REPO_URL, useStarCount } from "./starCount.ts";
import { Tooltip } from "./Tooltip.tsx";
import type { Locale, MessageKey } from "@/i18n";

/** The same words in every interface language, so it is not in the message catalogue. */
const STAR_LABEL = "Star on GitHub";

/** Top-bar link that invites a star on the public repository. */
export function StarButton({ t, locale }: { t: (key: MessageKey) => string; locale: Locale }) {
  const count = useStarCount();
  const shown = count === null ? null : new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(count);
  return (
    <Tooltip label={t("starHint")} align="end">
      <a className="btn btn--ghost btn--md topbar__star" href={REPO_URL} target="_blank" rel="noopener noreferrer">
        <span className="btn__icon" aria-hidden="true">
          <Star size={18} strokeWidth={1.75} />
        </span>
        {/* The link is named by its text, so what is read matches what is seen. */}
        <span className="btn__label" lang="en">
          {STAR_LABEL}
        </span>
        {shown === null ? null : (
          <>
            {" "}
            <span className="topbar__star-count">{shown}</span>{" "}
            <span className="topbar__star-unit">{t("starCount")}</span>
          </>
        )}
      </a>
    </Tooltip>
  );
}
