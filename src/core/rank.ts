export interface Vote {
  voterSeat: number;
  targetSeat: number;
  score: number;
}

export interface RankedSeat {
  seat: number;
  median: number;
  borda: number;
  votes: number;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] as number;
  const left = sorted[mid - 1] as number;
  const right = sorted[mid] as number;
  return (left + right) / 2;
}

export function rankSeats(seats: readonly number[], votes: readonly Vote[]): RankedSeat[] {
  const scores = new Map<number, number[]>();
  const borda = new Map<number, number>();
  for (const seat of seats) {
    scores.set(seat, []);
    borda.set(seat, 0);
  }
  const byVoter = new Map<number, Vote[]>();
  for (const vote of votes) {
    if (vote.voterSeat === vote.targetSeat) continue;
    if (!scores.has(vote.targetSeat)) continue;
    scores.get(vote.targetSeat)?.push(vote.score);
    const list = byVoter.get(vote.voterSeat) ?? [];
    list.push(vote);
    byVoter.set(vote.voterSeat, list);
  }
  for (const list of byVoter.values()) {
    const sorted = [...list].sort(
      (a, b) => b.score - a.score || a.targetSeat - b.targetSeat,
    );
    sorted.forEach((vote, index) => {
      const current = borda.get(vote.targetSeat) as number;
      borda.set(vote.targetSeat, current + (sorted.length - 1 - index));
    });
  }
  const ranked = seats.map((seat) => {
    const seatScores = scores.get(seat) as number[];
    return {
      seat,
      median: median(seatScores),
      borda: borda.get(seat) as number,
      votes: seatScores.length,
    };
  });
  ranked.sort(
    (a, b) => b.median - a.median || b.borda - a.borda || a.seat - b.seat,
  );
  return ranked;
}

/**
 * Kendall's W over a completed rank matrix.
 * Self-scores are absent, so each voter gets a midrank on their own seat.
 * Returns null when fewer than two voters or two seats are present.
 */
export function kendallW(seats: readonly number[], votes: readonly Vote[]): number | null {
  const voters = [
    ...new Set(
      votes.filter((vote) => vote.voterSeat !== vote.targetSeat).map((vote) => vote.voterSeat),
    ),
  ];
  const n = seats.length;
  const m = voters.length;
  if (m < 2 || n < 2) return null;
  const rankSums = new Map<number, number>();
  for (const seat of seats) rankSums.set(seat, 0);
  for (const voter of voters) {
    const mine = votes.filter(
      (vote) => vote.voterSeat === voter && vote.targetSeat !== voter && seats.includes(vote.targetSeat),
    );
    const sorted = [...mine].sort(
      (a, b) => b.score - a.score || a.targetSeat - b.targetSeat,
    );
    const ranks = new Map<number, number>();
    sorted.forEach((vote, index) => ranks.set(vote.targetSeat, index + 1));
    for (const seat of seats) {
      const rank = ranks.get(seat) ?? (n + 1) / 2;
      rankSums.set(seat, (rankSums.get(seat) as number) + rank);
    }
  }
  const total = [...rankSums.values()].reduce((sum, value) => sum + value, 0);
  const average = total / n;
  let dispersion = 0;
  for (const value of rankSums.values()) {
    dispersion += (value - average) ** 2;
  }
  const denom = (m * m * (n ** 3 - n)) / 12;
  return dispersion / denom;
}
