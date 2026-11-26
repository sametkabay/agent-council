interface CouncilHallProps {
  agentCount: number;
  caption: string;
}

export function CouncilHall({ agentCount, caption }: CouncilHallProps) {
  const seats = Array.from({ length: agentCount }, (_, index) => index);
  return (
    <section className="hall-wrap">
      <div className="hall" aria-hidden="true">
        <div className="table" />
        {seats.map((seat) => {
          const angle = (Math.PI * 2 * seat) / agentCount - Math.PI / 2;
          const left = 50 + Math.cos(angle) * 36;
          const top = 50 + Math.sin(angle) * 36;
          return (
            <div key={seat} className="seat" style={{ left: `${left}%`, top: `${top}%` }}>
              <span className="paper" />
              <span>{seat + 1}</span>
            </div>
          );
        })}
      </div>
      <p>{caption}</p>
    </section>
  );
}
