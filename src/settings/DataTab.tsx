import { Check, Database, Download, History, KeyRound, RotateCcw, Trash2, Upload } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { MessageKey } from "@/i18n";
import { rememberedKeyCount } from "@/models/library";
import { LARGE_FILE_BYTES } from "@/replay/io";
import { Banner } from "@/ui/Banner.tsx";
import { Button } from "@/ui/Button.tsx";
import { useFlash } from "@/ui/useFlash.ts";
import { useToast } from "@/ui/toastContext.ts";
import type { Confirm } from "@/ui/useConfirm.tsx";
import { FilePicker } from "./FilePicker.tsx";
import { describeExport, describeImport, downloadModelsFile, importModelsFile } from "./transfer.ts";
import type { ModelLibrary } from "./useModelLibrary.ts";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

function Block({ icon, title, help, children }: { icon: ReactNode; title: string; help: string; children: ReactNode }) {
  return (
    <section className="data-block">
      <h3 className="data-block__title">
        <span aria-hidden="true">{icon}</span>
        {title}
      </h3>
      <p className="data-block__help">{help}</p>
      <div className="data-block__actions">{children}</div>
    </section>
  );
}

type ImportState = { state: "idle" } | { state: "checking" } | { state: "done"; ok: boolean; text: string };

/**
 * Settings → Data (ui-ux-v2 §4.4): models in and out, sessions, keys and the full reset. Every
 * destructive step asks first; the reset asks for a word.
 */
export function DataTab({
  t,
  library,
  ask,
  onImportReplay,
  onClearSessions,
  onResetAll,
}: {
  t: T;
  library: ModelLibrary;
  ask: Confirm["ask"];
  /** Opens a replay file in the app. */
  onImportReplay: (file: File) => void;
  onClearSessions: () => Promise<void>;
  onResetAll: () => Promise<void>;
}) {
  const toast = useToast();
  const [imported, setImported] = useState<ImportState>({ state: "idle" });
  /** The export button shows a check for 1.2 s after a successful download (ui-ux-v2 §8.3). */
  const [exportedFlash, flashExport] = useFlash();
  const remembered = rememberedKeyCount(library.vault);

  const importModels = async (file: File) => {
    setImported({ state: "checking" });
    const summary = await importModelsFile(library, file);
    setImported({ state: "done", ok: summary.ok, text: describeImport(summary, t) });
  };

  const clearSessions = async () => {
    if (!(await ask({ title: t("dataSessionsClearTitle"), body: t("dataSessionsClearBody"), confirmLabel: t("dataSessionsClear"), danger: true }))) return;
    await onClearSessions();
    toast({ tone: "success", message: t("dataSessionsCleared") });
  };

  const forgetKeys = async () => {
    if (!(await ask({ title: t("dataKeysForgetTitle"), body: t("dataKeysForgetBody"), confirmLabel: t("dataKeysForget"), danger: true }))) return;
    library.vault.clearAll();
    await library.refresh();
    toast({ tone: "success", message: t("dataKeysForgotten") });
  };

  const resetAll = async () => {
    const word = t("dataResetWord");
    const confirmed = await ask({
      title: t("dataResetTitle"),
      body: t("dataResetBody"),
      confirmLabel: t("dataReset"),
      danger: true,
      requireText: word,
      requireLabel: t("dataResetType", { word }),
    });
    if (confirmed) await onResetAll();
  };

  return (
    <div className="data-tab">
      <Block icon={<Database size={18} strokeWidth={1.75} />} title={t("dataModels")} help={t("dataModelsHelp")}>
        <Button
          variant="secondary"
          icon={exportedFlash ? <Check size={18} strokeWidth={1.75} /> : <Download size={18} strokeWidth={1.75} />}
          aria-disabled={library.models.length === 0 || undefined}
          onClick={() => {
            if (library.models.length === 0) return;
            downloadModelsFile(library);
            flashExport();
            toast({ tone: "success", message: describeExport(library.models.length, t) });
          }}
        >
          {t("mdlExport")}
        </Button>
        <FilePicker icon={<Upload size={18} strokeWidth={1.75} />} onFile={(file) => void importModels(file)} testId="data-import-input" loading={imported.state === "checking"}>
          {t("mdlImport")}
        </FilePicker>
        {imported.state === "checking" ? (
          <p className="note" role="status">
            {t("dataImportChecking")}
          </p>
        ) : null}
        {imported.state === "done" ? (
          <div className="data-block__result" role={imported.ok ? "status" : "alert"}>
            <Banner tone={imported.ok ? "info" : "danger"}>{imported.text}</Banner>
          </div>
        ) : null}
      </Block>

      <Block icon={<History size={18} strokeWidth={1.75} />} title={t("dataSessions")} help={t("dataSessionsHelp")}>
        <FilePicker
          icon={<Upload size={18} strokeWidth={1.75} />}
          accept=".json,.ndjson,application/json"
          testId="data-replay-input"
          onFile={(file) => {
            void (async () => {
              if (file.size > LARGE_FILE_BYTES && !(await ask({ title: t("dataLargeTitle"), body: t("io_large"), confirmLabel: t("dataLargeOpen") }))) return;
              onImportReplay(file);
            })();
          }}
        >
          {t("dataReplayImport")}
        </FilePicker>
        <Button variant="danger" icon={<Trash2 size={18} strokeWidth={1.75} />} onClick={() => void clearSessions()}>
          {t("dataSessionsClear")}
        </Button>
      </Block>

      <Block icon={<KeyRound size={18} strokeWidth={1.75} />} title={t("dataKeys")} help={t("dataKeysHelp")}>
        <p className="data-block__count" data-testid="remembered-count">
          {t("dataKeysRemembered", { n: remembered })}
        </p>
        <Button variant="danger" icon={<Trash2 size={18} strokeWidth={1.75} />} onClick={() => void forgetKeys()}>
          {t("dataKeysForget")}
        </Button>
      </Block>

      <Block icon={<RotateCcw size={18} strokeWidth={1.75} />} title={t("dataResetSection")} help={t("dataResetHelp")}>
        <Button variant="danger" icon={<RotateCcw size={18} strokeWidth={1.75} />} onClick={() => void resetAll()}>
          {t("dataReset")}
        </Button>
      </Block>
    </div>
  );
}
