import type { ReactNode } from "react";
import type { MessageKey } from "@/i18n";
import { Button } from "@/ui/Button.tsx";
import { Dialog } from "@/ui/Dialog.tsx";
import { Kbd } from "@/ui/Kbd.tsx";
import { modKeyLabel } from "@/ui/modKey.ts";

type T = (key: MessageKey) => string;

interface Row {
  keys: ReactNode;
  action: MessageKey;
  scope: MessageKey;
}

function Combo({ parts }: { parts: string[] }) {
  return (
    <span className="shortcuts__keys">
      {parts.map((part, index) => (
        <Kbd key={`${part}-${index}`}>{part}</Kbd>
      ))}
    </span>
  );
}

/**
 * The shortcut list (ui-ux-v2 §5.6), opened with `?`. Keys with a modifier work always; the single
 * keys can be turned off in Settings → General, and the list says so when they are.
 */
export function ShortcutsDialog({
  t,
  open,
  singleKeys,
  onClose,
  onWatchDemo,
}: {
  t: T;
  open: boolean;
  /** The single-key shortcuts are on. */
  singleKeys: boolean;
  onClose: () => void;
  /** Offered when the demo can be watched from here. */
  onWatchDemo?: () => void;
}) {
  const mod = modKeyLabel();
  const rows: Row[] = [
    { keys: <Combo parts={[mod, "↵"]} />, action: "kbStart", scope: "kbScopeComposer" },
    { keys: <Combo parts={[mod, ","]} />, action: "kbSettings", scope: "kbScopeEverywhere" },
    { keys: <Combo parts={["Esc"]} />, action: "kbEsc", scope: "kbScopeEverywhere" },
    { keys: <Combo parts={["/"]} />, action: "kbFocus", scope: "kbScopeSingle" },
    { keys: <Combo parts={["N"]} />, action: "kbNew", scope: "kbScopeSingle" },
    { keys: <Combo parts={["H"]} />, action: "kbHistory", scope: "kbScopeSingle" },
    { keys: <Combo parts={["?"]} />, action: "kbHelp", scope: "kbScopeSingle" },
    { keys: <Combo parts={["Space"]} />, action: "kbPause", scope: "kbScopeReplay" },
    { keys: <Combo parts={["←", "→"]} />, action: "kbStep", scope: "kbScopeReplay" },
  ];
  return (
    <Dialog open={open} onClose={onClose} title={t("kbTitle")} closeLabel={t("kbClose")} size="md">
      {open ? (
        <div className="shortcuts">
          <table className="shortcuts__table">
            <tbody>
              {rows.map((row) => (
                <tr key={row.action}>
                  <th scope="row">{t(row.action)}</th>
                  <td>{row.keys}</td>
                  <td className="shortcuts__scope">{t(row.scope)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note" role="note">
            {singleKeys ? t("kbSingleNote") : t("kbSingleOff")}
          </p>
          {onWatchDemo ? (
            <div className="shortcuts__foot">
              <Button variant="secondary" onClick={onWatchDemo}>
                {t("kbWatchDemo")}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </Dialog>
  );
}
