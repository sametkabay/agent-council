/** Three seats around a table: a ring of three dots and one in the middle. */
export function LogoMark({ size = 28 }: { size?: number }) {
  const seats = [
    { cx: 14, cy: 5.5, color: "var(--c-agent-1)" },
    { cx: 21.4, cy: 18.2, color: "var(--c-agent-2)" },
    { cx: 6.6, cy: 18.2, color: "var(--c-agent-3)" },
  ];
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true" focusable="false">
      <circle cx="14" cy="14" r="9.5" fill="none" stroke="var(--c-border-strong)" strokeWidth="1.5" />
      {seats.map((seat) => (
        <circle key={seat.color} cx={seat.cx} cy={seat.cy} r="3.4" fill={seat.color} />
      ))}
      <circle cx="14" cy="14" r="2.2" fill="var(--c-text)" />
    </svg>
  );
}
