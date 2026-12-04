import { Cpu, Database, Info, SlidersHorizontal } from "lucide-react";
import { useCallback, useRef } from "react";
import type { Locale, MessageKey } from "@/i18n";
import type { Prefs } from "@/prefs";
import { Dialog } from "@/ui/Dialog.tsx";
import { isSettingsTab, type SettingsTab } from "@/ui/route.ts";
import { Tabs, type TabItem } from "@/ui/Tabs.tsx";
import { useConfirm } from "@/ui/useConfirm.tsx";
import { useMediaQuery } from "@/ui/useMediaQuery.ts";
import { AboutTab } from "./AboutTab.tsx";
import { DataTab } from "./DataTab.tsx";
import { GeneralTab } from "./GeneralTab.tsx";
import { ModelsTab } from "./ModelsTab.tsx";
import type { ModelLibrary } from "./useModelLibrary.ts";

/** The rail sits at the side from 1024 px; below that the tabs run along the top. */
export const RAIL_QUERY = "(min-width: 1024px)";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/**
 * Settings (ui-ux-v2 §4.1): a native dialog with four tabs. Closing it, or switching tab, while
 * the model form has unsaved changes asks first.
 */
export function SettingsDialog({
  t,
  locale,
  open,
  tab,
  sub,
  onTab,
  onNavigate,
  onClose,
  prefs,
  onPrefs,
  library,
  onImportReplay,
  onClearSessions,
  onResetAll,
  onWatchDemo,
  notice = null,
  onCreateSession,
  focusModelId,
}: {
  t: T;
  locale: Locale;
  open: boolean;
  tab: SettingsTab;
  /** `new`, a model id, or `null`, below the Models tab. */
  sub: string | null;
  onTab: (tab: SettingsTab) => void;
  onNavigate: (sub: string | null) => void;
  onClose: () => void;
  prefs: Prefs;
  onPrefs: (patch: Partial<Prefs>) => void;
  library: ModelLibrary;
  onImportReplay: (file: File) => void;
  onClearSessions: () => Promise<void>;
  onResetAll: () => Promise<void>;
  onWatchDemo: () => void;
  /** A line above the add-model flow (the home's "New session" with no model opens Models with one). */
  notice?: string | null;
  /** The toast after the first model offers to go to the new-session screen. */
  onCreateSession?: () => void;
  /** A model row to scroll to and mark in the Models list. */
  focusModelId?: string | null;
}) {
  const rail = useMediaQuery(RAIL_QUERY);
  const { ask, element } = useConfirm({ cancel: t("confirmCancel"), close: t("confirmClose") });
  const dirty = useRef(false);
  const setDirty = useCallback((value: boolean) => {
    dirty.current = value;
  }, []);

  /** Runs `action` now, or after the user agrees to drop what the model form holds. */
  const guard = (action: () => void) => {
    if (!dirty.current) {
      action();
      return;
    }
    void ask({ title: t("mdlDiscardTitle"), body: t("mdlDiscardBody"), confirmLabel: t("mdlDiscard"), danger: true }).then((ok) => {
      if (ok) action();
    });
  };

  /** Escape / close on a model form leaves the list (same as Cancel); on the list it closes Settings. */
  const requestClose = () => {
    if (tab === "models" && sub) {
      guard(() => onNavigate(null));
      return;
    }
    guard(onClose);
  };

  const tabs: readonly TabItem[] = [
    { id: "general", label: t("tabGeneral"), icon: <SlidersHorizontal size={18} strokeWidth={1.75} /> },
    { id: "models", label: t("tabModels"), icon: <Cpu size={18} strokeWidth={1.75} /> },
    { id: "data", label: t("tabData"), icon: <Database size={18} strokeWidth={1.75} /> },
    { id: "about", label: t("tabAbout"), icon: <Info size={18} strokeWidth={1.75} /> },
  ];
  return (
    <>
      <Dialog open={open} onClose={requestClose} title={t("settings")} closeLabel={t("settingsClose")} size="lg" sheetOnPhone flush className="settings">
        <Tabs
          tabs={tabs}
          selected={tab}
          onSelect={(id) => {
            if (isSettingsTab(id) && id !== tab) guard(() => onTab(id));
          }}
          label={t("settingsTabs")}
          orientation={rail ? "vertical" : "horizontal"}
        >
          {(id) => {
            if (id === "general") return <GeneralTab t={t} prefs={prefs} onChange={onPrefs} />;
            if (id === "models") return <ModelsTab t={t} locale={locale} library={library} sub={tab === "models" ? sub : null} onNavigate={onNavigate} onDirty={setDirty} ask={ask} notice={notice} {...(onCreateSession ? { onCreateSession } : {})} focusModelId={focusModelId ?? null} />;
            if (id === "data") {
              return <DataTab t={t} library={library} ask={ask} onImportReplay={onImportReplay} onClearSessions={onClearSessions} onResetAll={onResetAll} />;
            }
            return <AboutTab t={t} onWatchDemo={onWatchDemo} />;
          }}
        </Tabs>
      </Dialog>
      {element}
    </>
  );
}
