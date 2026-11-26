const EXACT_LIMIT = 4_000_000;

function words(text: string): string[] {
  return text.split(/\s+/).filter((word) => word !== "");
}

function lcsLength(left: readonly string[], right: readonly string[]): number {
  let previous = new Array<number>(right.length + 1).fill(0);
  for (const a of left) {
    const row = new Array<number>(right.length + 1).fill(0);
    right.forEach((b, index) => {
      row[index + 1] =
        a === b ? (previous[index] ?? 0) + 1 : Math.max(previous[index + 1] ?? 0, row[index] ?? 0);
    });
    previous = row;
  }
  return previous[right.length] ?? 0;
}

function overlap(left: readonly string[], right: readonly string[]): number {
  const counts = new Map<string, number>();
  for (const word of left) counts.set(word, (counts.get(word) ?? 0) + 1);
  let shared = 0;
  for (const word of right) {
    const count = counts.get(word) ?? 0;
    if (count > 0) {
      shared += 1;
      counts.set(word, count - 1);
    }
  }
  return shared;
}

/**
 * Share of words that changed between two texts: 0 identical, 1 nothing in common.
 * Word-level LCS; very long inputs fall back to a bag-of-words overlap.
 */
export function diffRatio(before: string, after: string): number {
  const a = words(before);
  const b = words(after);
  if (a.length === 0 && b.length === 0) return 0;
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  ) {
    end += 1;
  }
  const midA = a.slice(start, a.length - end);
  const midB = b.slice(start, b.length - end);
  const common =
    start +
    end +
    (midA.length * midB.length <= EXACT_LIMIT ? lcsLength(midA, midB) : overlap(midA, midB));
  const ratio = 1 - (2 * common) / (a.length + b.length);
  return Math.round(Math.max(0, ratio) * 10_000) / 10_000;
}
