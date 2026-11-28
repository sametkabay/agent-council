import { CircleAlert, CircleCheck, Copy, KeyRound, Pencil, Trash2, Zap } from "lucide-react";
import type { Locale, MessageKey } from "@/i18n";
import type { KeyState } from "@/models/library";
import { connectionMessage, connectionShort } from "@/models/messages";
import { effectiveBaseUrl, type ModelEntry } from "@/models/types";
import { PROVIDERS } from "@/providers-http";
import { Badge } from "@/ui/Badge.tsx";
import { IconButton } from "@/ui/Button.tsx";
import { cx } from "@/ui/cx.ts";
import { ProviderBadge } from "./ProviderGrid.tsx";
import { providerName } from "./providerName.ts";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** A test older than this is shown faded: it says less about the model today. */
export const STALE_TEST_MS = 7 * 24 * 60 * 60 * 1000;

function hostOf(entry: ModelEntry): string | null {
  if (!PROVIDERS[entry.provider].custom && entry.provider !== "ollama") return null;
  try {
    return new URL(effectiveBaseUrl(entry)).host;
  } catch {
    return null;
  }
}

function KeyChip({ state, t, onFix }: { state: KeyState; t: T; onFix: () => void }) {
  if (state === "missing") {
    return (
      <button type="button" className="model-chip model-chip--danger" onClick={onFix}>
        <KeyRound size={14} strokeWidth={1.75} aria-hidden="true" />
        {t("mdlKeyMissing")}
      </button>
    );
  }
  const text = state === "none" ? t("mdlKeyNone") : state === "device" ? t("mdlKeyDevice") : t("mdlKeySession");
  return (
    <span className={cx("model-chip", state === "device" && "model-chip--warning")}>
      <KeyRound size={14} strokeWidth={1.75} aria-hidden="true" />
      {text}
    </span>
  );
}

/** The result of the last test: running, never run, passed, or failed with the reason in words. */
function TestStatus({ entry, testing, locale, t, now }: { entry: ModelEntry; testing: boolean; locale: Locale; t: T; now: number }) {
  const last = entry.lastTest;
  const stale = last !== undefined && now - last.at > STALE_TEST_MS;
  if (testing) {
    return (
      <p className="model-row__status" role="status">
        <Badge tone="accent">{t("mdlTesting")}</Badge>
      </p>
    );
  }
  if (!last) {
    return (
      <p className="model-row__status">
        <Badge>{t("mdlNotTested")}</Badge>
      </p>
    );
  }
  return (
    <div className={cx("model-row__status", stale && "model-row__status--stale")} data-testid="test-status">
      {last.ok ? (
        <Badge tone="success">
          <CircleCheck size={14} strokeWidth={1.75} aria-hidden="true" />
          {last.ms === undefined ? t("mdlTestOk") : t("mdlTestOkMs", { ms: last.ms })}
        </Badge>
      ) : (
        <Badge tone="danger">
          <CircleAlert size={14} strokeWidth={1.75} aria-hidden="true" />
          {t("mdlTestFailed", { reason: last.code ? connectionShort(last.code, locale) : "?" })}
        </Badge>
      )}
      {!last.ok && last.code ? <p className="model-row__error">{connectionMessage(last.code, locale)}</p> : null}
      {stale ? <p className="model-row__note">{t("mdlTestStale")}</p> : null}
    </div>
  );
}

/** One model of the library: who it is, how its key stands, how its last test went, and what can be done to it. */
export function ModelRow({
  entry,
  keyState,
  testing,
  marked = false,
  locale,
  t,
  now,
  onTest,
  onEdit,
  onDuplicate,
  onDelete,
  onFixKey,
  canDuplicate,
}: {
  entry: ModelEntry;
  keyState: KeyState;
  testing: boolean;
  /** Marked with a frame: the row a failed session pointed at. */
  marked?: boolean;
  locale: Locale;
  t: T;
  now: number;
  onTest: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onFixKey: () => void;
  canDuplicate: boolean;
}) {
  const host = hostOf(entry);
  return (
    <li className={cx("model-row", marked && "model-row--marked")} data-model-id={entry.id}>
      <ProviderBadge provider={entry.provider} />
      <div className="model-row__main">
        <p className="model-row__title">{entry.label}</p>
        <p className="model-row__meta" lang="en" translate="no">
          {providerName(entry.provider, t)} · {entry.model}
          {host ? ` · ${host}` : ""}
        </p>
        <KeyChip state={keyState} t={t} onFix={onFixKey} />
      </div>
      <TestStatus entry={entry} testing={testing} locale={locale} t={t} now={now} />
      <div className="model-row__actions">
        <IconButton size="sm" data-test-button="" label={t("mdlActionTest", { name: entry.label })} icon={<Zap className={testing ? "spin" : undefined} size={18} strokeWidth={1.75} />} aria-disabled={testing || undefined} onClick={() => (testing ? undefined : onTest())} />
        <IconButton size="sm" label={t("mdlActionEdit", { name: entry.label })} icon={<Pencil size={18} strokeWidth={1.75} />} onClick={onEdit} />
        <IconButton
          size="sm"
          label={canDuplicate ? t("mdlActionDuplicate", { name: entry.label }) : t("mdlLimitReason")}
          icon={<Copy size={18} strokeWidth={1.75} />}
          aria-disabled={canDuplicate ? undefined : true}
          onClick={() => (canDuplicate ? onDuplicate() : undefined)}
        />
        <IconButton size="sm" label={t("mdlActionDelete", { name: entry.label })} icon={<Trash2 size={18} strokeWidth={1.75} />} onClick={onDelete} />
      </div>
    </li>
  );
}
