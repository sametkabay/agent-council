import { seatLayout } from "./geometry";
import { useHallLayout } from "./useStage";

/**
 * Stands where the hall will be while its chunk loads. It wears the hall's own classes and
 * proportions (the stage box, one placeholder per seat card), so the screen does not move when
 * the real hall arrives.
 */
export function HallSkeleton({ count }: { count: number }) {
  const layout = useHallLayout();
  const geo = seatLayout(count, layout);
  return (
    <section className="hs hs-skeleton" aria-hidden="true">
      <div className="hs-shell" data-bare="true">
        <div className="hs-main">
          <div className="hs-stage" style={{ aspectRatio: `${geo.width} / ${geo.height}` }} />
          <ul className="hs-cards">
            {Array.from({ length: count }, (_, seat) => (
              <li key={seat} className="hs-card hs-card--skeleton" />
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
