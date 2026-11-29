import type { LucideIcon } from "lucide-react";
import type { ReactElement, ReactNode } from "react";

export type TableCenterLayout = "table" | "strip";

/**
 * The middle of the table (ui-ux-v3 §3.2): the phase, large and with its icon; the round; and in a
 * live session the time spent. On a desktop it is the glass ellipse the cards sit on; on a phone it
 * is a strip above the list (§5.3). A new phase fades in with a small rise (reduced: fade only).
 */
export function TableCenter({
  phase,
  icon: Icon,
  round,
  elapsed,
  foot,
  layout,
  testId,
}: {
  phase: string;
  icon: LucideIcon;
  /** "Round 1 / 2". */
  round?: string;
  /** "0:41", live only. The demo has no clock. */
  elapsed?: string;
  /** A last small line under the meta: the referee's name in a session. */
  foot?: ReactNode;
  layout: TableCenterLayout;
  testId?: string;
}): ReactElement {
  return (
    <div className="table-center" data-layout={layout} data-testid={testId}>
      <div className="table-center__content">
        {/* Keyed by the phase: a new phase is a new element, so its entrance plays once. */}
        <p className="table-center__phase" key={phase}>
          <Icon className="table-center__icon" size={layout === "table" ? 22 : 18} strokeWidth={1.75} aria-hidden="true" />
          <span>{phase}</span>
        </p>
        {round === undefined && elapsed === undefined ? null : (
          <p className="table-center__meta">
            {round === undefined ? null : <span>{round}</span>}
            {elapsed === undefined ? null : <span className="table-center__time">{elapsed}</span>}
          </p>
        )}
        {foot === undefined ? null : <p className="table-center__foot">{foot}</p>}
      </div>
    </div>
  );
}
