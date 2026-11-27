import { Ellipsis } from "lucide-react";
import { useState } from "react";
import type { MessageKey } from "@/i18n";
import { IconButton } from "@/ui/Button.tsx";
import { Popover } from "@/ui/Popover.tsx";

type T = (key: MessageKey) => string;

/**
 * The quick actions at the end of the seat row (ui-ux-v2 §5.3). Each is one deliberate click that
 * fills or empties several seats; none of them runs on its own.
 */
export function SeatMenu({
  t,
  canSame,
  canSpread,
  canClear,
  onSame,
  onSpread,
  onClear,
}: {
  t: T;
  canSame: boolean;
  canSpread: boolean;
  canClear: boolean;
  onSame: () => void;
  onSpread: () => void;
  onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      label={t("cmpActions")}
      placement="bottom-end"
      trigger={<IconButton label={t("cmpActions")} tooltip={false} icon={<Ellipsis size={18} strokeWidth={1.75} />} />}
    >
      <div className="seat-menu">
        {canSame ? (
          <button type="button" className="seat-menu__item" onClick={run(onSame)}>
            {t("cmpSame")}
          </button>
        ) : null}
        {canSpread ? (
          <button type="button" className="seat-menu__item" onClick={run(onSpread)}>
            {t("cmpSpread")}
          </button>
        ) : null}
        <button type="button" className="seat-menu__item" disabled={!canClear} onClick={run(onClear)}>
          {t("cmpClear")}
        </button>
      </div>
    </Popover>
  );
}
