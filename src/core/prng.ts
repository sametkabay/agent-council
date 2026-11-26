/** Deterministic PRNG. Same seed, same sequence. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(rng() * (index + 1));
    const current = copy[index] as T;
    copy[index] = copy[swap] as T;
    copy[swap] = current;
  }
  return copy;
}

const LABELS = ["A", "B", "C", "D", "E", "F"] as const;

/** Label array indexed by seat. Length matches `agentCount`. */
export function assignLabels(agentCount: number, rng: () => number): string[] {
  return shuffle(LABELS.slice(0, agentCount), rng);
}

export function labelAt(labels: readonly string[], seat: number): string {
  const label = labels[seat];
  if (label === undefined) {
    throw new Error(`Missing label for seat ${seat + 1}`);
  }
  return label;
}
