import { ArrowLeft, Download, Plus, Upload } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ProviderId } from "@/core/config";
import type { Locale, MessageKey } from "@/i18n";
import { keyState, sharedKeyCount, type SaveModelInput } from "@/models/library";
import { MODEL_LIMIT, type ModelEntry } from "@/models/types";
import { isReducedMotion } from "@/ui/reducedMotion.ts";
import { Banner } from "@/ui/Banner.tsx";
import { Button } from "@/ui/Button.tsx";
import { EmptyState } from "@/ui/EmptyState.tsx";
import { Skeleton } from "@/ui/Skeleton.tsx";
import { Tooltip } from "@/ui/Tooltip.tsx";
import { useToast } from "@/ui/toastContext.ts";
import type { Confirm } from "@/ui/useConfirm.tsx";
import { FilePicker } from "./FilePicker.tsx";
import { ModelForm, type SaveOutcome } from "./ModelForm.tsx";
import { ModelRow } from "./ModelRow.tsx";
import { ProviderGrid } from "./ProviderGrid.tsx";
import { providerName } from "./providerName.ts";
import { describeExport, describeImport, downloadModelsFile, importModelsFile } from "./transfer.ts";
import type { ModelLibrary } from "./useModelLibrary.ts";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** Three small dots round a table: the empty library, drawn. */
function EmptyTable() {
  return (
    <svg width="64" height="40" viewBox="0 0 64 40" fill="none" aria-hidden="true">
      <ellipse cx="32" cy="22" rx="24" ry="12" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="14" cy="8" r="3" fill="currentColor" />
      <circle cx="32" cy="4" r="3" fill="currentColor" />
      <circle cx="50" cy="8" r="3" fill="currentColor" />
    </svg>
  );
}

/** `returnFocus` target when the last row is deleted. */
const EMPTY = "\u0000empty";

interface NewFlow {
  provider: ProviderId | null;
  from: ModelEntry | null;
}

/**
 * Settings → Models (ui-ux-v2 §4.3): the list, and below it the two-step add flow and the edit
 * form. The address says which one shows: `#settings/models` the list, `/new` the provider cards
 * and then the form, `/<id>` the edit form.
 */
export function ModelsTab({
  t,
  locale,
  library,
  sub,
  onNavigate,
  onDirty,
  ask,
  notice = null,
  onCreateSession,
  focusModelId = null,
}: {
  t: T;
  locale: Locale;
  library: ModelLibrary;
  /** `new`, a model id, or `null` for the list. */
  sub: string | null;
  onNavigate: (sub: string | null) => void;
  onDirty: (dirty: boolean) => void;
  ask: Confirm["ask"];
  /** A line above the add flow, e.g. "At least one model is needed for a session." */
  notice?: string | null;
  /** The toast after the very first model offers to go to the composer. */
  onCreateSession?: () => void;
  /** A model to scroll to and mark when the list shows (the failed result's "Test model"). */
  focusModelId?: string | null;
}) {
  const toast = useToast();
  const { models, vault } = library;
  const [flow, setFlow] = useState<NewFlow>({ provider: null, from: null });
  const [focusKey, setFocusKey] = useState(false);
  const [now] = useState(() => Date.now());
  const dirty = useRef(false);
  const full = models.length >= MODEL_LIMIT;

  const editing = useMemo(() => (sub && sub !== "new" ? models.find((model) => model.id === sub) : undefined), [sub, models]);
  const view: "list" | "providers" | "new" | "edit" =
    sub === "new" ? (flow.provider ? "new" : "providers") : editing ? "edit" : "list";

  // Leaving `new` forgets the pick, and leaving a form forgets "open at the key field".
  const [seen, setSeen] = useState({ sub, view });
  if (seen.sub !== sub || seen.view !== view) {
    setSeen({ sub, view });
    if (sub !== "new") setFlow({ provider: null, from: null });
    if (view === "list") setFocusKey(false);
  }
  // An address that names no model (deleted, or typed wrong) shows the list.
  useEffect(() => {
    if (library.ready && sub && sub !== "new" && !editing) onNavigate(null);
  }, [library.ready, sub, editing, onNavigate]);

  // "Test model" from a failed result lands on the row of the model that failed. Nothing is tested here:
  // the user presses the row's test button. The mark is a frame round the row, gone after 2.5 s.
  const listRef = useRef<HTMLUListElement>(null);
  const [marked, setMarked] = useState<string | null>(null);
  // The target is used once per Settings visit: going to an edit form and back does not scroll again.
  const consumed = useRef<string | null>(null);
  useEffect(() => {
    if (!focusModelId) consumed.current = null;
  }, [focusModelId]);
  useEffect(() => {
    if (!focusModelId || view !== "list" || !library.ready || consumed.current === focusModelId) return;
    const row = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-model-id]") ?? [])].find((item) => item.dataset.modelId === focusModelId);
    if (!row) return;
    consumed.current = focusModelId;
    row.scrollIntoView({ block: "center", behavior: isReducedMotion() ? "auto" : "smooth" });
    row.querySelector<HTMLElement>("[data-test-button]")?.focus({ preventScroll: true });
    setMarked(focusModelId);
  }, [focusModelId, view, library.ready]);
  useEffect(() => {
    if (!marked) return;
    const timer = setTimeout(() => setMarked(null), 2500);
    return () => clearTimeout(timer);
  }, [marked]);

  // The row's "⋯" goes away while its form shows, and a deleted row takes it along. Where the focus
  // goes when the list is back: that row's "⋯", or with no row left the empty state's action.
  const returnFocus = useRef<string | null>(null);
  useEffect(() => {
    const target = returnFocus.current;
    if (!target || view !== "list" || !library.ready) return;
    let element: HTMLElement | null | undefined;
    if (target === EMPTY) {
      if (models.length > 0) return;
      element = document.querySelector<HTMLElement>(".models .empty-state__action button");
    } else {
      const row = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-model-id]") ?? [])].find((item) => item.dataset.modelId === target);
      element = row?.querySelector<HTMLElement>(".model-row__actions [aria-haspopup]");
    }
    returnFocus.current = null;
    element?.focus({ preventScroll: true });
  }, [view, library.ready, models]);

  const trackDirty = useCallback(
    (value: boolean) => {
      dirty.current = value;
      onDirty(value);
    },
    [onDirty],
  );

  const leave = async () => {
    if (dirty.current && !(await ask({ title: t("mdlDiscardTitle"), body: t("mdlDiscardBody"), confirmLabel: t("mdlDiscard"), danger: true }))) return;
    onNavigate(null);
  };

  const save = async (input: SaveModelInput): Promise<SaveOutcome> => {
    const ref = input.existing?.keyRef ?? (input.draft.provider === "custom" ? null : input.draft.provider);
    const typed = input.apiKey?.trim() ?? "";
    if (ref !== null && typed !== "" && vault.has(ref)) {
      const others = sharedKeyCount(models, ref, input.existing?.id);
      if (others > 0) {
        const n = others + (input.existing ? 1 : 0);
        const confirmed = await ask({
          title: t("mdlKeyChangeTitle"),
          body: t(n === 1 ? "mdlKeySharedOne" : "mdlKeySharedMany", { n, provider: providerName(input.draft.provider, t) }),
          confirmLabel: t("mdlKeyChangeAll"),
        });
        if (!confirmed) return "cancelled";
      }
    }
    const first = !input.existing && models.length === 0;
    const saved = await library.save(input);
    toast(
      first
        ? {
            tone: "success",
            message: t("mdlAddedFirst", { name: saved.label }),
            ...(onCreateSession ? { action: { label: t("mdlCreateSession"), onAction: onCreateSession } } : {}),
          }
        : { tone: "success", message: t(input.existing ? "mdlSaved" : "mdlAdded", { name: saved.label }) },
    );
    trackDirty(false);
    onNavigate(null);
    return "saved";
  };

  const remove = async (entry: ModelEntry) => {
    const at = models.findIndex((model) => model.id === entry.id);
    const neighbour = models[at + 1] ?? models[at - 1];
    returnFocus.current = neighbour ? neighbour.id : EMPTY;
    const removed = await library.remove(entry);
    toast({
      message: t("mdlDeleted", { name: entry.label }),
      action: {
        label: t("mdlUndo"),
        onAction: () => {
          library.restore(removed).catch(() => toast({ tone: "danger", message: t("mdlLimitReason") }));
        },
      },
    });
  };

  const duplicate = (entry: ModelEntry) => {
    if (full) return;
    returnFocus.current = entry.id;
    setFlow({ provider: entry.provider, from: entry });
    onNavigate("new");
  };

  const importFile = async (file: File) => {
    const summary = await importModelsFile(library, file);
    toast({ tone: summary.ok ? "success" : "danger", message: describeImport(summary, t) });
  };

  const addButton = (
    <Tooltip label={t("mdlLimitReason")} align="end">
      <Button
        variant="primary"
        icon={<Plus size={18} strokeWidth={1.75} />}
        aria-disabled={full || undefined}
        onClick={() => {
          if (!full) onNavigate("new");
        }}
      >
        {t("mdlAdd")}
      </Button>
    </Tooltip>
  );

  if (!library.ready) {
    return (
      <div className="models" aria-busy="true">
        <Skeleton lines={4} />
      </div>
    );
  }

  const noticeBanner = notice ? <Banner tone="info" role="status">{notice}</Banner> : null;

  if (view === "providers") {
    return (
      <div className="models">
        {noticeBanner}
        <div className="models__head">
          <Button variant="ghost" size="sm" icon={<ArrowLeft size={16} strokeWidth={1.75} />} onClick={() => void leave()}>
            {t("mdlBackToList")}
          </Button>
          <h3 className="models__title">{t("mdlPickProvider")}</h3>
        </div>
        <ProviderGrid t={t} onPick={(provider) => setFlow({ provider, from: null })} />
      </div>
    );
  }

  if (view === "new" && flow.provider) {
    return (
      <div className="models">
        {noticeBanner}
        <ModelForm
          key={`new-${flow.provider}-${flow.from?.id ?? ""}`}
          t={t}
          locale={locale}
          vault={vault}
          provider={flow.provider}
          {...(flow.from ? { from: flow.from } : {})}
          onSave={save}
          onCancel={() => void leave()}
          {...(flow.from
            ? {}
            : {
                onChangeProvider: async () => {
                  if (dirty.current && !(await ask({ title: t("mdlDiscardTitle"), body: t("mdlDiscardBody"), confirmLabel: t("mdlDiscard"), danger: true }))) return;
                  setFlow({ provider: null, from: null });
                },
              })}
          onDirty={trackDirty}
        />
      </div>
    );
  }

  if (view === "edit" && editing) {
    return (
      <div className="models">
        <ModelForm
          key={editing.id}
          t={t}
          locale={locale}
          vault={vault}
          provider={editing.provider}
          entry={editing}
          focusKey={focusKey}
          onSave={save}
          onCancel={() => void leave()}
          onDirty={trackDirty}
        />
      </div>
    );
  }

  return (
    <div className="models">
      {!library.persistent ? <Banner tone="warning">{t("mdlMemoryOnly")}</Banner> : null}
      <div className="models__head">
        <h3 className="models__title">{t("mdlTitle", { n: models.length, max: MODEL_LIMIT })}</h3>
        <div className="models__tools">
          <FilePicker icon={<Upload size={18} strokeWidth={1.75} />} onFile={(file) => void importFile(file)} testId="models-import-input">
            {t("mdlImport")}
          </FilePicker>
          <Button
            variant="secondary"
            icon={<Download size={18} strokeWidth={1.75} />}
            aria-disabled={models.length === 0 || undefined}
            onClick={() => {
              if (models.length === 0) return;
              downloadModelsFile(library);
              toast({ tone: "success", message: describeExport(models.length, t) });
            }}
          >
            {t("mdlExport")}
          </Button>
          {/* Empty: the one primary action is the card's "Add your first model" (ui-ux-v3 §4.9). */}
          {models.length > 0 ? addButton : null}
        </div>
      </div>
      <p className="note">{t("mdlRefereeNote")}</p>
      {models.length === 0 ? (
        <EmptyState
          icon={<EmptyTable />}
          title={t("mdlEmptyTitle")}
          description={t("mdlEmptyText")}
          action={
            <Button variant="primary" icon={<Plus size={18} strokeWidth={1.75} />} onClick={() => onNavigate("new")}>
              {t("mdlAddFirst")}
            </Button>
          }
        />
      ) : (
        <ul className="model-list" aria-label={t("mdlListLabel")} ref={listRef}>
          {models.map((entry) => (
            <ModelRow
              key={entry.id}
              entry={entry}
              keyState={keyState(entry, vault)}
              testing={library.testing.has(entry.id)}
              marked={view === "list" && marked === entry.id}
              locale={locale}
              t={t}
              now={now}
              canDuplicate={!full}
              onTest={() => void library.test(entry)}
              onEdit={() => {
                returnFocus.current = entry.id;
                onNavigate(entry.id);
              }}
              onDuplicate={() => duplicate(entry)}
              onDelete={() => void remove(entry)}
              onFixKey={() => {
                returnFocus.current = entry.id;
                setFocusKey(true);
                onNavigate(entry.id);
              }}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
