import { translate, type Locale, type MessageKey } from "@/i18n";
import type { SessionListItem } from "@/storage/db";

interface HistoryListProps {
  locale: Locale;
  items: SessionListItem[];
  onOpen: (sid: string) => void;
  onDelete: (sid: string) => void;
  /** Opens the session in the replay. */
  onReplay?: (sid: string) => void;
}

export function HistoryList({ locale, items, onOpen, onDelete, onReplay }: HistoryListProps) {
  const t = (key: MessageKey, vars?: Record<string, string | number>) => translate(locale, key, vars);
  return (
    <section className="panel">
      <h2>{t("historyTitle")}</h2>
      {items.length === 0 ? <p>{t("historyEmpty")}</p> : null}
      <ul className="history">
        {items.map((item) => (
          <li key={item.sid}>
            <div>
              <strong>{item.question}</strong>
              <div className="meta">
                {new Date(item.createdAt).toLocaleString(locale)} ·{" "}
                {item.status === "failed"
                  ? t("historyFailed")
                  : item.winnerSeat === null
                    ? ""
                    : t("historyWinner", { seat: item.winnerSeat + 1 })}
              </div>
            </div>
            <button type="button" onClick={() => onOpen(item.sid)}>
              {t("historyOpen")}
            </button>
            {onReplay ? (
              <button type="button" onClick={() => onReplay(item.sid)}>
                {t("histReplay")}
              </button>
            ) : null}
            <button type="button" onClick={() => onDelete(item.sid)}>
              {t("historyDelete")}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
