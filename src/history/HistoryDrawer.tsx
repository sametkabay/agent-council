import { Download, History, Play, Search, Trash2 } from "lucide-react";
import { useState } from "react";
import type { Locale, MessageKey } from "@/i18n";
import { ImportButton } from "@/replay/ImportButton";
import type { SessionListItem } from "@/storage/db";
import { Badge } from "@/ui/Badge";
import { Banner } from "@/ui/Banner";
import { ActionMenu } from "@/ui/ActionMenu";
import { Button } from "@/ui/Button";
import { Drawer } from "@/ui/Drawer";
import { EmptyState } from "@/ui/EmptyState";
import { useMediaQuery } from "@/ui/useMediaQuery";
import { useToast } from "@/ui/toastContext";
import { filterSessions, groupSessions, relativeTime, type HistoryGroupId } from "./groups";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

const GROUP_TITLE: Record<HistoryGroupId, MessageKey> = { today: "hsToday", week: "hsWeek", older: "hsOlder" };

export interface HistoryDrawerProps {
  t: T;
  locale: Locale;
  open: boolean;
  onClose: () => void;
  /** Newest first. `null` while the store is being read. */
  items: SessionListItem[] | null;
  /** The failed sessions the user stopped: their chip says "Stopped" (a stop is stored as a failure). */
  stopped?: ReadonlySet<string>;
  /** A problem with a file just imported, shown inside the drawer because the page behind it is inert. */
  error: string | null;
  /** Storage did not open: the drawer says so too, since on a phone it covers the page's own notice (ui-ux-v2 §8.4). */
  storageUnavailable?: boolean;
  onDismissError: () => void;
  /** The session's result screen. */
  onOpen: (sid: string) => void;
  onReplay: (sid: string) => void;
  /** Resolves true once the file was downloaded; the toast waits for it. */
  onExport: (sid: string) => Promise<boolean>;
  /** Deletes the session and, when it can, hands back the way to bring it back (the toast's Undo). */
  onDelete: (sid: string) => Promise<(() => Promise<void>) | undefined>;
  /** The pinned sample recording. */
  onSample: () => void;
  onImport: (file: File) => void;
  /** The moment the drawer was opened: the groups and the relative times are measured from it. */
  now: number;
}

/**
 * The saved sessions as a right-hand drawer (ui-ux-v2 §2.7): search, import, the pinned sample
 * record, then the sessions grouped by day. Each row says what it does (ui-ux-v3 §4.8, B26): on a
 * wide screen "Open" (the result) and "Replay" as labelled buttons, and "⋯" for Export and Delete
 * (with Undo); on a phone the row itself opens the result and "⋯" holds the rest.
 */
export function HistoryDrawer(props: HistoryDrawerProps) {
  const { t, locale, open, items, now } = props;
  const toast = useToast();
  const narrow = useMediaQuery("(max-width: 639px)");
  const [query, setQuery] = useState("");
  // A closed drawer forgets its search.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) setQuery("");
  }

  const all = items ?? [];
  const shown = filterSessions(all, query);
  const groups = groupSessions(shown, now);
  const searching = query.trim() !== "";

  const remove = async (item: SessionListItem) => {
    const restore = await props.onDelete(item.sid);
    toast({
      message: t("hsDeleted"),
      ...(restore ? { action: { label: t("mdlUndo"), onAction: () => void restore().then(() => toast({ tone: "success", message: t("hsRestored") }), () => toast({ tone: "danger", message: t("hsRestoreFailed") })) } } : {}),
    });
  };

  return (
    <Drawer open={open} onClose={props.onClose} title={t("hsTitle")} closeLabel={t("hsClose")} flush className="hd">
      <div className="hd__tools">
        <div className="hd__search">
          <Search size={16} strokeWidth={1.75} aria-hidden="true" />
          <input
            type="search"
            className="hd__input"
            aria-label={t("hsSearch")}
            placeholder={t("hsSearchPlaceholder")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            data-autofocus
          />
        </div>
        <ImportButton t={t} onFile={props.onImport} />
      </div>

      <div className="hd__scroll">
        {props.storageUnavailable ? (
          <Banner tone="warning" role="status">
            {t("storageUnavailable")}
          </Banner>
        ) : null}
        {props.error ? (
          <Banner
            tone="danger"
            title={props.error}
            action={
              <Button size="sm" variant="ghost" onClick={props.onDismissError}>
                {t("toastClose")}
              </Button>
            }
          />
        ) : null}

        <button type="button" className="hd__sample" onClick={props.onSample}>
          <span className="hd__sample-icon" aria-hidden="true">
            <Play size={18} strokeWidth={1.75} />
          </span>
          <span className="hd__sample-text">
            <span className="hd__sample-title">{t("hsSample")}</span>
            <span className="hd__sample-help">{t("hsSampleHelp")}</span>
          </span>
          <Badge tone="accent">{t("hsSampleBadge")}</Badge>
        </button>

        <p className="ins-sr" role="status">
          {searching ? t("hsCount", { n: shown.length }) : ""}
        </p>

        {items === null ? <div className="hd__loading" aria-busy="true" /> : null}
        {items !== null && all.length === 0 ? (
          // No button here: the pinned sample row above is the one way to the sample record (ui-ux-v3 §4.8).
          <EmptyState icon={<History size={24} strokeWidth={1.75} />} title={t("hsEmpty")} description={t("hsEmptyHelp")} />
        ) : null}
        {all.length > 0 && shown.length === 0 ? <p className="hd__none">{t("hsNoMatch", { query: query.trim() })}</p> : null}

        {groups.map((group) => (
          <section key={group.id} className="hd__group" aria-labelledby={`hd-group-${group.id}`}>
            <h3 id={`hd-group-${group.id}`} className="hd__group-title">
              {t(GROUP_TITLE[group.id])}
            </h3>
            <ul className="hd__list">
              {group.items.map((item) => (
                <li key={item.sid} className="hd__row" data-status={item.status}>
                  <button type="button" className="hd__main" onClick={() => props.onOpen(item.sid)}>
                    <span className="hd__question">{item.question}</span>
                    <span className="hd__meta">
                      <time dateTime={new Date(item.createdAt).toISOString()} title={new Date(item.createdAt).toLocaleString(locale)}>
                        {relativeTime(item.createdAt, now, locale)}
                      </time>
                      {item.winnerLabel ? <span className="hd__winner" translate="no">{t("hsWinner", { name: item.winnerLabel })}</span> : null}
                      {item.status === "failed" && props.stopped?.has(item.sid) ? (
                        <Badge tone="neutral">{t("hsStopped")}</Badge>
                      ) : (
                        <Badge tone={item.status === "failed" ? "danger" : "success"}>{item.status === "failed" ? t("hsFailed") : t("hsDone")}</Badge>
                      )}
                    </span>
                  </button>
                  <div className="hd__actions" role="group" aria-label={item.question}>
                    {narrow ? null : (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => props.onOpen(item.sid)}>
                          {t("hsOpen")}
                        </Button>
                        <Button size="sm" variant="ghost" icon={<Play size={16} strokeWidth={1.75} />} onClick={() => props.onReplay(item.sid)}>
                          {t("hsReplay")}
                        </Button>
                      </>
                    )}
                    <ActionMenu
                      label={t("hsMore")}
                      items={[
                        ...(narrow ? [{ label: t("hsReplay"), icon: <Play size={16} strokeWidth={1.75} />, onSelect: () => props.onReplay(item.sid) }] : []),
                        {
                          label: t("hsExport"),
                          icon: <Download size={16} strokeWidth={1.75} />,
                          onSelect: () =>
                            void props.onExport(item.sid).then(
                              (ok) => toast(ok ? { tone: "success", message: t("hsExported") } : { tone: "danger", message: t("hsExportFailed") }),
                              () => toast({ tone: "danger", message: t("hsExportFailed") }),
                            ),
                        },
                        { label: t("hsDelete"), icon: <Trash2 size={16} strokeWidth={1.75} />, danger: true, onSelect: () => void remove(item) },
                      ]}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Drawer>
  );
}
