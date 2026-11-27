import type { Locale } from "@/i18n";
import { CouncilStage } from "./CouncilStage";
import type { UseStage } from "./useStage";
import { useHallLayout } from "./useStage";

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
}

/** The stage for the app: picks the layout for the viewport and wires the beat queue to the scene. */
export function CouncilHall({ stage, locale, seatNames, refereeName, refereePending, pace, onSeat }: CouncilHallProps) {
  const layout = useHallLayout();
  return (
    <CouncilStage
      state={stage.view.state}
      speed={stage.view.speed}
      reduced={stage.reduced}
      locale={locale}
      layout={layout}
      seatNames={seatNames}
      refereeName={refereeName}
      {...(refereePending ? { refereePending } : {})}
      {...(pace === undefined ? {} : { pace })}
      {...(onSeat ? { onSeat } : {})}
    />
  );
}
