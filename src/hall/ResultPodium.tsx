import { Crown } from "lucide-react";
import type { ReactElement } from "react";
import type { Locale, MessageKey } from "@/i18n";
import { translate } from "@/i18n";
import { agentName } from "@/stage/agentNames";
import { shortenModelName } from "@/stage/modelName";
import { useMediaQuery } from "@/ui/useMediaQuery.ts";
import { glyphChar } from "./glyphChars";
import { GlyphIcon } from "./glyphs";
import { numberFormat } from "./hallText";

/** A model name on the podium keeps at most this many characters; the full name sits in `title`. */
const PODIUM_MODEL_MAX = 24;
/** On a phone a seat is one third of the width (ui-ux-v3 §5.3): the name is cut shorter, so it stays in its column. */
const PODIUM_MODEL_MAX_NARROW = 12;
const PHONE_QUERY = "(max-width: 639px)";

export interface PodiumSeat {
  seat: number;
  /** Place in the ranking; `null` when the session was not scored. */
  rank: number | null;
  /** The score (median) behind the place. */
  score: number | null;
  /** How the seat stands in a session that did not finish. Left out for a scored one. */
  state?: "done" | "failed" | "open";
  winner?: boolean;
}

interface PodiumProps {
  locale: Locale;
  seats: readonly PodiumSeat[];
  /** The model of each seat, already numbered when two seats share one. */
  models: readonly string[];
  /** The list's name: "Podium" or "Podium · not scored". */
  label: string;
  /** Pressing a seat goes to its answer. Seats without an answer are not buttons. */
  canGo: (seat: number) => boolean;
  onGo: (seat: number) => void;
  /** A stopped session names no seat in error: its open seats read "Stopped". */
  stopped?: boolean;
}

/**
 * The podium (ui-ux-v3 §4.5): the seats in ranking order, each with its avatar, its own name and model,
 * and "#place · score". The winner's avatar is the large one and wears the crown. In a session that did
 * not finish there is no ranking, so the seats keep their order and say what became of them: done, error,
 * or not reached. Colour is never the only cue: glyph, crown and "#1", `!` and "Error".
 */
export function ResultPodium({ locale, seats, models, label, canGo, onGo, stopped = false }: PodiumProps): ReactElement {
  const t = (key: MessageKey, vars?: Record<string, string | number>) => translate(locale, key, vars);
  const numbers = numberFormat(locale);
  const modelMax = useMediaQuery(PHONE_QUERY) ? PODIUM_MODEL_MAX_NARROW : PODIUM_MODEL_MAX;
  return (
    <ol className="podium" aria-label={label}>
      {seats.map((item) => {
        const name = agentName(locale, item.seat);
        const model = models[item.seat] ?? "";
        const failed = item.state === "failed";
        const meta =
          item.rank !== null && item.score !== null
            ? `#${item.rank} · ${numbers.format(item.score)}`
            : item.state === "failed"
              ? t("result_seatFailed")
              : item.state === "done"
                ? t("result_seatDone")
                : stopped
                  ? t("status_stopped")
                  : t("result_seatNotReached");
        const body = (
          <>
            <span className="podium__avatar" data-failed={failed ? "true" : undefined}>
              <GlyphIcon seat={item.seat} size={item.winner ? 26 : 18} />
              {item.winner ? <Crown className="podium__crown" size={20} strokeWidth={2} aria-hidden="true" /> : null}
              {failed ? (
                <span className="podium__alert" aria-hidden="true">
                  !
                </span>
              ) : null}
            </span>
            <span className="podium__text">
              <span className="podium__name">
                <span className="visually-hidden">{glyphChar(item.seat)} </span>
                {name}
              </span>
              {model ? (
                <span className="podium__model" title={model}>
                  {shortenModelName(model, modelMax)}
                </span>
              ) : null}
              <span className="podium__meta" data-state={item.state}>
                {meta}
              </span>
            </span>
          </>
        );
        return (
          <li key={item.seat} className={`podium__seat seat-tone seat-tone--${item.seat % 6}`} data-winner={item.winner ? "true" : undefined}>
            {canGo(item.seat) ? (
              <button type="button" className="podium__go" title={t("result_podiumGo", { name })} onClick={() => onGo(item.seat)}>
                {body}
              </button>
            ) : (
              <div className="podium__go podium__go--static">{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
