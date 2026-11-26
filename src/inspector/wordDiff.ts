export type DiffKind = "same" | "add" | "del";

export interface DiffOp {
  kind: DiffKind;
  text: string;
}

/** Above this many table cells the exact diff is skipped: everything old is deleted, everything new added. */
const EXACT_CELLS = 4_000_000;

function words(text: string): string[] {
  return text.split(/\s+/).filter((word) => word !== "");
}

function push(ops: DiffOp[], kind: DiffKind, word: string): void {
  const last = ops.at(-1);
  if (last && last.kind === kind) last.text += ` ${word}`;
  else ops.push({ kind, text: word });
}

/**
 * Word-level diff with the same split as `core/diff.ts`. Runs of the same kind are merged, so the
 * view shows phrases, not single words. Pure; the inspector draws additions with `+` and
 * deletions with `−` so colour is never the only cue.
 */
export function diffWords(before: string, after: string): DiffOp[] {
  const a = words(before);
  const b = words(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
  const midA = a.slice(start, a.length - end);
  const midB = b.slice(start, b.length - end);

  const ops: DiffOp[] = [];
  for (const word of a.slice(0, start)) push(ops, "same", word);

  if (midA.length * midB.length > EXACT_CELLS) {
    for (const word of midA) push(ops, "del", word);
    for (const word of midB) push(ops, "add", word);
  } else {
    const width = midB.length + 1;
    const table = new Uint32Array((midA.length + 1) * width);
    for (let i = midA.length - 1; i >= 0; i -= 1) {
      for (let j = midB.length - 1; j >= 0; j -= 1) {
        table[i * width + j] =
          midA[i] === midB[j]
            ? (table[(i + 1) * width + j + 1] ?? 0) + 1
            : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
      }
    }
    let i = 0;
    let j = 0;
    while (i < midA.length && j < midB.length) {
      if (midA[i] === midB[j]) {
        push(ops, "same", midA[i] as string);
        i += 1;
        j += 1;
      } else if ((table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0)) {
        push(ops, "del", midA[i] as string);
        i += 1;
      } else {
        push(ops, "add", midB[j] as string);
        j += 1;
      }
    }
    for (; i < midA.length; i += 1) push(ops, "del", midA[i] as string);
    for (; j < midB.length; j += 1) push(ops, "add", midB[j] as string);
  }

  for (const word of a.slice(a.length - end)) push(ops, "same", word);
  return ops;
}
