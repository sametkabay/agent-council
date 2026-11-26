import { labelAt, mulberry32, assignLabels } from "./prng.ts";
import { clampScore, readDecisions, readScores } from "./parse.ts";
import { kendallW, rankSeats, type RankedSeat, type Vote } from "./rank.ts";
import type {
  CouncilConfig,
  CouncilEvent,
  Critique,
  ModelClient,
  Phase,
} from "./types.ts";
import { LIMITS } from "./types.ts";
import { summaryFaithful, whyWinner } from "./why.ts";

export class CouncilError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "CouncilError";
    this.code = code;
  }
}

export interface CouncilResult {
  winnerSeat: number;
  winnerText: string;
  winnerSummary: string | null;
  summaryUsed: boolean;
  whyEn: string;
  whyTr: string;
  ranking: RankedSeat[];
  /** Winner first, then the rest of the ranking. */
  ordered: Array<{ seat: number; text: string; median: number; borda: number }>;
  events: CouncilEvent[];
  callCount: number;
}

function normalizeProfile(value: string | null): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

export function assertCouncilConfig(config: CouncilConfig): void {
  if (
    !Number.isInteger(config.agentCount) ||
    config.agentCount < LIMITS.minAgents ||
    config.agentCount > LIMITS.maxAgents
  ) {
    throw new CouncilError("agent_count", "agentCount must be an integer from 2 to 6");
  }
  if (
    !Number.isInteger(config.rounds) ||
    config.rounds < LIMITS.minRounds ||
    config.rounds > LIMITS.maxRounds
  ) {
    throw new CouncilError("rounds", "rounds must be an integer from 2 to 4");
  }
  if (!Number.isInteger(config.seed)) {
    throw new CouncilError("seed", "seed must be an integer");
  }
  if (typeof config.question !== "string" || config.question.trim() === "") {
    throw new CouncilError("question", "question is required");
  }
  if (!Object.prototype.hasOwnProperty.call(config, "hakemProfileId")) {
    throw new CouncilError(
      "hakem",
      "hakemProfileId is required; pass null when the user does not pick a referee model",
    );
  }
  if (
    config.summarizeOverChars !== undefined &&
    (!Number.isInteger(config.summarizeOverChars) || config.summarizeOverChars < 1)
  ) {
    throw new CouncilError("summary_limit", "summarizeOverChars must be a positive integer");
  }
}

export async function runCouncil(
  config: CouncilConfig,
  model: ModelClient,
): Promise<CouncilResult> {
  assertCouncilConfig(config);
  const agentCount = config.agentCount;
  const rounds = config.rounds;
  const limit = config.summarizeOverChars ?? LIMITS.summarizeOverChars;
  const profile = normalizeProfile(config.hakemProfileId);
  const seats = Array.from({ length: agentCount }, (_, index) => index);
  const texts = new Map<number, string>();
  const events: CouncilEvent[] = [];
  let seq = 0;
  let callCount = 0;
  const critiques = new Map<number, Critique[]>();
  let lastRanking: RankedSeat[] = seats.map((seat) => ({
    seat,
    median: 0,
    borda: 0,
    votes: 0,
  }));

  const emit = (
    type: string,
    round: number | null,
    phase: Phase | null,
    seat: number | "hakem" | null,
    data: Record<string, unknown>,
  ) => {
    seq += 1;
    events.push({ v: 1, seq, t: seq, type, round, phase, seat, data });
  };

  emit("session.created", null, null, null, {
    question: config.question,
    agentCount,
    rounds,
    seed: config.seed,
    hakemProfileId: profile,
    summarizeOverChars: limit,
  });
  emit("session.started", null, null, null, {});

  for (let round = 1; round <= rounds; round += 1) {
    const writing: Phase = round === 1 ? "answer" : "revise";
    emit("phase.started", round, writing, null, {});
    if (round === 1) {
      const answers = await Promise.all(
        seats.map(async (seat) => {
          const prompt = [
            `Question: ${config.question}`,
            `You are seat ${seat + 1} of ${agentCount}.`,
            "Write your own answer. Do not score anyone.",
          ].join("\n");
          callCount += 1;
          const response = await model.complete({
            phase: "answer",
            round,
            seat,
            question: config.question,
            prompt,
          });
          return { seat, text: response.text.trim() };
        }),
      );
      for (const answer of answers) {
        if (!answer.text) {
          throw new CouncilError("empty_answer", `Seat ${answer.seat + 1} returned an empty answer`);
        }
        texts.set(answer.seat, answer.text);
        emit("call.completed", round, "answer", answer.seat, { phase: "answer" });
        emit("answer.submitted", round, "answer", answer.seat, { text: answer.text });
      }
    } else {
      const revisions = await Promise.all(
        seats.map(async (seat) => {
          const incoming = critiques.get(seat) ?? [];
          const previousText = texts.get(seat) ?? "";
          const prompt = [
            `Question: ${config.question}`,
            "Your previous answer:",
            previousText,
            "Critiques:",
            ...incoming.map((item) => `- ${item.fromLabel} score ${item.score}: ${item.issue}`),
            "Accept, partially accept, or reject each critique with a reason, then revise.",
          ].join("\n");
          callCount += 1;
          const response = await model.complete({
            phase: "revise",
            round,
            seat,
            question: config.question,
            prompt,
            previousText,
            critiques: incoming,
          });
          const revised = response.text.trim() || previousText;
          return { seat, revised, decisions: readDecisions(response) };
        }),
      );
      for (const revision of revisions) {
        texts.set(revision.seat, revision.revised);
        emit("call.completed", round, "revise", revision.seat, { phase: "revise" });
        emit("revision.submitted", round, "revise", revision.seat, {
          decisions: revision.decisions,
          text: revision.revised,
        });
      }
    }
    emit("phase.completed", round, writing, null, {});

    const labels = assignLabels(agentCount, mulberry32((config.seed + round * 997) >>> 0));
    const seatOfLabel = new Map<string, number>();
    seats.forEach((seat) => seatOfLabel.set(labelAt(labels, seat), seat));
    emit("phase.started", round, "score", null, {
      labels: seats.map((seat) => ({ seat, label: labelAt(labels, seat) })),
    });

    const scored = await Promise.all(
      seats.map(async (seat) => {
        const targets = seats
          .filter((other) => other !== seat)
          .map((other) => ({ seat: other, label: labelAt(labels, other) }));
        const prompt = [
          "Score every other answer from 1 to 10. Do not score yourself.",
          `Your label is ${labelAt(labels, seat)}.`,
          ...targets.map((target) => `Label ${target.label}:\n${texts.get(target.seat) ?? ""}`),
          'Reply with a JSON array of {"targetLabel","score","issue"}.',
        ].join("\n");
        callCount += 1;
        const response = await model.complete({
          phase: "score",
          round,
          seat,
          question: config.question,
          prompt,
          targets,
          ownLabel: labelAt(labels, seat),
        });
        return { seat, response };
      }),
    );

    const votes: Vote[] = [];
    const nextCritiques = new Map<number, Critique[]>();
    for (const seat of seats) nextCritiques.set(seat, []);
    for (const row of scored) {
      emit("call.completed", round, "score", row.seat, { phase: "score" });
      for (const vote of readScores(row.response)) {
        const target = seatOfLabel.get(vote.targetLabel);
        if (target === undefined) {
          emit("score.dropped", round, "score", row.seat, {
            reason: "unknown_label",
            targetLabel: vote.targetLabel,
          });
          continue;
        }
        if (target === row.seat) {
          emit("score.dropped", round, "score", row.seat, {
            reason: "self",
            targetLabel: vote.targetLabel,
          });
          continue;
        }
        const score = clampScore(vote.score);
        if (score === null) {
          emit("score.dropped", round, "score", row.seat, {
            reason: "bad_score",
            targetLabel: vote.targetLabel,
          });
          continue;
        }
        votes.push({ voterSeat: row.seat, targetSeat: target, score });
        nextCritiques.get(target)?.push({
          fromSeat: row.seat,
          fromLabel: labelAt(labels, row.seat),
          score,
          issue: vote.issue || "No specific issue given",
        });
      }
    }
    critiques.clear();
    for (const [seat, list] of nextCritiques) critiques.set(seat, list);
    lastRanking = rankSeats(seats, votes);
    emit("scores.computed", round, "score", null, {
      table: lastRanking,
      w: kendallW(seats, votes),
      voteCount: votes.length,
    });
    emit("phase.completed", round, "score", null, {
      survivors: lastRanking.map((row) => row.seat),
    });
  }

  const winner = lastRanking[0];
  if (!winner) throw new CouncilError("ranking", "ranking was empty");
  const winnerText = texts.get(winner.seat) ?? "";
  emit("ranking.final", rounds, "score", winner.seat, {
    ranking: lastRanking,
    why: whyWinner(winner.seat, winner.median, "en"),
  });

  let winnerSummary: string | null = null;
  let summaryUsed = false;
  if (profile && winnerText.length > limit) {
    callCount += 1;
    const first = await model.complete({
      phase: "summarize",
      round: rounds,
      seat: "hakem",
      question: config.question,
      prompt: `Shorten this answer. Profile ${profile}.\n${winnerText}`,
      sourceText: winnerText,
      hakemProfileId: profile,
      repair: false,
    });
    let gate = summaryFaithful(winnerText, first.text);
    let chosen = first.text;
    if (!gate.ok) {
      callCount += 1;
      const repair = await model.complete({
        phase: "summarize",
        round: rounds,
        seat: "hakem",
        question: config.question,
        prompt: `Repair the summary (${gate.reason ?? "rejected"}).\n${winnerText}`,
        sourceText: winnerText,
        hakemProfileId: profile,
        repair: true,
        repairReason: gate.reason,
      });
      gate = summaryFaithful(winnerText, repair.text);
      chosen = repair.text;
    }
    if (gate.ok) {
      winnerSummary = chosen;
      summaryUsed = true;
      emit("referee.summary.completed", rounds, "summarize", "hakem", {
        profile,
        chars: chosen.length,
      });
    } else {
      emit("referee.summary.failed", rounds, "summarize", "hakem", {
        profile,
        reason: gate.reason ?? "rejected",
      });
    }
  } else {
    emit("referee.summary.skipped", rounds, "summarize", "hakem", {
      reason: profile ? "under_threshold" : "no_model",
    });
  }

  emit("session.completed", rounds, null, winner.seat, {
    winnerSeat: winner.seat,
    summaryUsed,
  });

  return {
    winnerSeat: winner.seat,
    winnerText,
    winnerSummary,
    summaryUsed,
    whyEn: whyWinner(winner.seat, winner.median, "en"),
    whyTr: whyWinner(winner.seat, winner.median, "tr"),
    ranking: lastRanking,
    ordered: lastRanking.map((row) => ({
      seat: row.seat,
      text: texts.get(row.seat) ?? "",
      median: row.median,
      borda: row.borda,
    })),
    events,
    callCount,
  };
}
