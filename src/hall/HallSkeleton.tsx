import { useStageMode } from "@/stage/stageMode";

/**
 * Stands where the composer's stage preview will be while its chunk loads. It wears the stage's own
 * classes and proportions (the reserved scene box on the ring and the grid, one fixed-height row
 * per seat on a phone), so the screen does not move when the real stage arrives.
 */
export function HallSkeleton({ count }: { count: number }) {
  const mode = useStageMode();
  return (
    <section className="cs cs-skeleton" data-mode={mode} data-count={count} data-preview="true" aria-hidden="true">
      <div className="cs-scene">
        {mode === "ring" ? null : <div className="cs-lead cs-lead--skeleton" />}
        <ul className="stage-ring" data-seats={count} data-layout={mode}>
          {Array.from({ length: count }, (_, seat) => (
            <li key={seat} className="cs-seat cs-seat--skeleton" />
          ))}
        </ul>
      </div>
    </section>
  );
}
