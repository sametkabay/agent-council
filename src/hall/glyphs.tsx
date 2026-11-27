import type { ReactElement } from "react";
import { agentColor } from "./glyphChars";

function polygon(points: number, radius: number, rotation: number, inner?: number): string {
  const total = inner === undefined ? points : points * 2;
  const out: string[] = [];
  for (let index = 0; index < total; index += 1) {
    const angle = ((index * 2 * Math.PI) / total) + rotation;
    const r = inner !== undefined && index % 2 === 1 ? inner : radius;
    out.push(`${(Math.sin(angle) * r).toFixed(2)},${(-Math.cos(angle) * r).toFixed(2)}`);
  }
  return out.join(" ");
}

interface ShapeProps {
  seat: number;
  /** Radius in the unit of the surrounding SVG. */
  r: number;
  fill?: string;
}

/** The filled, unmarked agent glyph centred on (0,0). Seals use frames with a mark instead. */
export function GlyphShape({ seat, r, fill }: ShapeProps): ReactElement {
  const color = fill ?? agentColor(seat);
  switch (seat % 6) {
    case 0:
      return <circle r={r} fill={color} />;
    case 1:
      return <polygon points={polygon(3, r * 1.15, 0)} fill={color} />;
    case 2:
      return <rect x={-r * 0.85} y={-r * 0.85} width={r * 1.7} height={r * 1.7} rx={r * 0.12} fill={color} />;
    case 3:
      return <polygon points={polygon(4, r * 1.2, 0)} fill={color} />;
    case 4:
      return <polygon points={polygon(5, r * 1.2, 0, r * 0.5)} fill={color} />;
    default:
      return <polygon points={polygon(5, r * 1.1, 0)} fill={color} />;
  }
}

/** A glyph as a small inline icon for HTML chips and cards. */
export function GlyphIcon({ seat, size = 14 }: { seat: number; size?: number }): ReactElement {
  return (
    <svg
      className="hs-glyph"
      width={size}
      height={size}
      viewBox="-12 -12 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <GlyphShape seat={seat} r={9} />
    </svg>
  );
}

/** The referee's mark: an "H" in a rounded frame. Not part of the agent glyph set. */
export function RefereeMark({ r }: { r: number }): ReactElement {
  return (
    <g>
      <rect x={-r} y={-r} width={r * 2} height={r * 2} rx={r * 0.35} fill="none" stroke="var(--c-accent)" strokeWidth={r * 0.18} />
      <path
        d={`M${-r * 0.45} ${-r * 0.55} V${r * 0.55} M${r * 0.45} ${-r * 0.55} V${r * 0.55} M${-r * 0.45} 0 H${r * 0.45}`}
        stroke="var(--c-accent)"
        strokeWidth={r * 0.2}
        strokeLinecap="round"
        fill="none"
      />
    </g>
  );
}

export type SealKind = "accept" | "partial" | "reject" | "error";

/** Decision seals: an empty frame with a mark. Shape, mark and colour all differ. */
export function DecisionSeal({ kind, r }: { kind: SealKind; r: number }): ReactElement {
  const color =
    kind === "accept" ? "var(--c-success)" : kind === "partial" ? "var(--c-warning)" : kind === "reject" ? "var(--c-text-muted)" : "var(--c-danger)";
  const w = r * 0.22;
  const frame =
    kind === "accept" ? (
      <circle r={r} fill="var(--c-surface)" stroke={color} strokeWidth={w} />
    ) : kind === "partial" ? (
      <polygon points={polygon(3, r * 1.2, 0)} fill="var(--c-surface)" stroke={color} strokeWidth={w} strokeLinejoin="round" />
    ) : kind === "reject" ? (
      <rect x={-r * 0.9} y={-r * 0.9} width={r * 1.8} height={r * 1.8} fill="var(--c-surface)" stroke={color} strokeWidth={w} />
    ) : (
      <polygon points={polygon(8, r * 1.05, Math.PI / 8)} fill="var(--c-surface)" stroke={color} strokeWidth={w} />
    );
  const mark =
    kind === "accept" ? (
      <path d={`M${-r * 0.45} 0 L${-r * 0.1} ${r * 0.38} L${r * 0.5} ${-r * 0.4}`} />
    ) : kind === "partial" ? (
      <path d={`M${-r * 0.4} ${r * 0.1} q${r * 0.2} ${-r * 0.3} ${r * 0.4} 0 t${r * 0.4} 0`} />
    ) : kind === "reject" ? (
      <path d={`M${-r * 0.4} ${-r * 0.4} L${r * 0.4} ${r * 0.4} M${r * 0.4} ${-r * 0.4} L${-r * 0.4} ${r * 0.4}`} />
    ) : (
      <path d={`M0 ${-r * 0.5} V${r * 0.1} M0 ${r * 0.42} V${r * 0.44}`} />
    );
  return (
    <g>
      {frame}
      <g stroke={color} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" fill="none">
        {mark}
      </g>
    </g>
  );
}
