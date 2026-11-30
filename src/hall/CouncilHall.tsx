import type { CouncilEvent } from "@/core/types";
import type { Locale } from "@/i18n";
import { useStageMode } from "@/stage/stageMode";
import { CouncilStage, type SeatActions } from "./CouncilStage";
import type { UseStage } from "./useStage";

interface CouncilHallProps {
  stage: UseStage;
  locale: Locale;
  seatNames: readonly string[];
  refereeName: string | null;
  refereePending?: boolean;
  /** `PACE` of this run: the CSS motion keeps step with the beat queue. */
  pace?: number;
  /** A seat was clicked: show its calls in the inspector. */
  onSeat?: (seat: number) => void;
  /** A live session: the clock at the table and the "Still thinking" count. */
  live?: boolean;
  elapsedMs?: number;
  /** The inspector is open beside the stage: narrower cards. */
  compact?: boolean;
  /** The composer's preview: empty seats, one line each. */
  preview?: boolean;
  /** The events so far, for the reader's draft, notes and thought. */
  events?: readonly CouncilEvent[];
  /** The reader's seat, when the caller holds it (the status line opens the reader too). */
  readerSeat?: number | null;
  onReaderSeat?: (seat: number | null) => void;
  /** A failed seat's actions: fix the model, show the call, stop the run. */
  actions?: SeatActions;
}

/** The stage for the app: picks the layout for the viewport and wires the beat queue to the scene. */
export function CouncilHall({ stage, locale, seatNames, refereeName, refereePending, pace, onSeat, live, elapsedMs, compact, preview, events, readerSeat, onReaderSeat, actions }: CouncilHallProps) {
  const mode = useStageMode();
  return (
    <CouncilStage
      state={stage.view.state}
      speed={stage.view.speed}
      reduced={stage.reduced}
      locale={locale}
      mode={mode}
      seatNames={seatNames}
      refereeName={refereeName}
      {...(refereePending ? { refereePending } : {})}
      {...(pace === undefined ? {} : { pace })}
      {...(onSeat ? { onSeat } : {})}
      {...(live ? { live } : {})}
      {...(elapsedMs === undefined ? {} : { elapsedMs })}
      {...(compact ? { compact } : {})}
      {...(preview ? { preview } : {})}
      {...(events ? { events } : {})}
      {...(readerSeat === undefined ? {} : { readerSeat })}
      {...(onReaderSeat ? { onReaderSeat } : {})}
      {...(actions ? { actions } : {})}
    />
  );
}
