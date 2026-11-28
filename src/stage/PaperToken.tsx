import type { CSSProperties, ReactElement } from "react";
import { GlyphIcon } from "@/hall/glyphs";
import type { Point } from "./tokenPath";

/** The token's box, in pixels (ui-ux-v3 §2.5): 36 × 24, the owner's glyph on a seat-coloured edge. */
export const TOKEN_W = 36;
export const TOKEN_H = 24;

/**
 * The "paper" a seat hands to its reader (K-0004 in v3): the card stays at its owner and this small
 * token carries the owner's glyph across. It moves with `transform` only, so a flight is never a
 * layout shift. `at` is the token's centre in the scene box.
 */
export function PaperToken({ seat, at, opacity, testId }: { seat: number; at: Point; opacity: number; testId?: string }): ReactElement {
  const style = {
    transform: `translate(${(at.x - TOKEN_W / 2).toFixed(1)}px, ${(at.y - TOKEN_H / 2).toFixed(1)}px)`,
    opacity,
  } as CSSProperties;
  return (
    <span className={`paper-token seat-tone seat-tone--${seat % 6}`} data-testid={testId} style={style} aria-hidden="true">
      <GlyphIcon seat={seat} size={12} />
      <span className="paper-token__lines" />
    </span>
  );
}
