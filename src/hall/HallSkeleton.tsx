import { seatLayout } from "./geometry";
import { useHallLayout } from "./useStage";

/**
 * Stands where the stage will be while its chunk loads. It wears the stage's own classes and
 * proportions (the reserved scene box in the wide layout, one fixed-height row per seat in the
 * list layout), so the screen does not move when the real stage arrives.
 */
export function HallSkeleton({ count }: { count: number }) {
  const layout = useHallLayout();
  const geo = seatLayout(count, layout);
  return (
    <section className="cs cs-skeleton" data-layout={layout} aria-hidden="true">
      {layout === "wide" ? (
        <div className="cs-scene" style={{ aspectRatio: `${geo.width} / ${geo.height}` }} />
      ) : (
        <div className="cs-scene">
          <div className="cs-referee" style={{ visibility: "hidden" }}>
            &nbsp;
          </div>
          <ul className="cs-seats">
            {Array.from({ length: count }, (_, seat) => (
              <li key={seat} className="cs-seat--skeleton" />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
