import type { ReactElement } from "react";
import { diffWords, type DiffOp } from "./wordDiff";
import type { Translate } from "./format";

function Column({ ops, side, t }: { ops: readonly DiffOp[]; side: "before" | "after"; t: Translate }): ReactElement {
  return (
    <div className="ins-diff-col" data-side={side}>
      {ops.map((op, index) => {
        if (op.kind === "same") return <span key={index}>{op.text} </span>;
        if (side === "before" && op.kind === "del") {
          return (
            <del key={index} className="ins-del">
              <span className="ins-sr">{t("insp_json_removed")}: </span>
              {op.text}{" "}
            </del>
          );
        }
        if (side === "after" && op.kind === "add") {
          return (
            <ins key={index} className="ins-add">
              <span className="ins-sr">{t("insp_json_added")}: </span>
              {op.text}{" "}
            </ins>
          );
        }
        return null;
      })}
    </div>
  );
}

/**
 * A word diff in two columns. The container query in `inspector.css` puts them side by side from
 * 560 px and stacks them below. Additions are underlined with a `+` mark, deletions struck through
 * with a `−` mark, so the diff reads without colour.
 */
export function DiffView({ before, after, label, t }: { before: string; after: string; label: string; t: Translate }): ReactElement {
  const ops = diffWords(before, after);
  return (
    <div className="ins-diff" role="region" aria-label={label} tabIndex={0}>
      <Column ops={ops} side="before" t={t} />
      <Column ops={ops} side="after" t={t} />
    </div>
  );
}
