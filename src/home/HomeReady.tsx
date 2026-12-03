import type { ComponentProps } from "react";
import { HallSkeleton } from "@/hall/HallSkeleton";
import { LazyScreenBoundary } from "@/hall/LazyScreenBoundary";
import { LazyCouncilHall } from "@/hall/lazyScreens";
import type { UseStage } from "@/hall/useStage";
import type { MessageKey } from "@/i18n";
import { Composer } from "./Composer";
import { StageSlot } from "./StageSlot";

interface HomeReadyProps {
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
  stage: UseStage;
  entering: boolean;
  seatNames: readonly string[];
  refereeName: string | null;
  refereePending: boolean;
  composer: ComponentProps<typeof Composer>;
}

/**
 * The home screen once there is a model (ui-ux-v2 §3.1, §5): the calm stage preview with the seats
 * the composer has chosen, then the composer. One column, so both share a width and a centre line.
 * The demo replay and the import live in the History drawer.
 */
export function HomeReady(props: HomeReadyProps) {
  const { stage } = props;
  return (
    <div className="home-ready" data-entering={props.entering ? "true" : undefined}>
      <LazyScreenBoundary t={props.t}>
        <StageSlot fallback={<HallSkeleton count={stage.view.state.count} />}>
          <LazyCouncilHall
            stage={stage}
            locale={props.composer.locale}
            seatNames={props.seatNames}
            refereeName={props.refereeName}
            refereePending={props.refereePending}
            preview
          />
        </StageSlot>
      </LazyScreenBoundary>
      <Composer {...props.composer} />
    </div>
  );
}
