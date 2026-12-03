import { diffRatio } from "./diff.ts";
import { EventLog, newSessionId, type Clock, type Draft } from "./events.ts";
import { checkDecisions, checkScores } from "./parse.ts";
import { assignLabels, labelAt, mulberry32 } from "./prng.ts";
import { kendallW, rankSeats, type RankedSeat, type Vote } from "./rank.ts";
import type {
  CouncilConfig,
  CouncilEvent,
  Critique,
  CritiqueDecision,
  LiveEvent,
  ModelClient,
  ModelDelta,
  ModelRequest,
  ModelResponse,
  EventPhase,
  Phase,
  ScoreVote,
} from "./types.ts";
import { LIMITS } from "./types.ts";
import { summaryPrompt, summaryRepairPrompt } from "./summary.ts";
import { summaryFaithful, whyWinner, type SummaryRejection } from "./why.ts";

/** Seats with at least one valid vote a round needs before it can be ranked. */
export const QUORUM = 2;

export class CouncilError extends Error {
  readonly code: string;
  /** Events written before the run stopped. Filled when the run fails after it started. */
  events: CouncilEvent[] = [];
  constructor(code: string, message: string) {
    super(message);
    this.name = "CouncilError";
    this.code = code;
  }
}

export interface CouncilResult {
  sid: string;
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

/** Runtime knobs. None of these change the protocol; tests inject them for deterministic logs. */
export interface RunOptions {
  /** Session id. Default: a fresh ULID. */
  sid?: string;
  /** Wall clock for `ts`. Default `Date.now`. */
  now?: () => number;
  /** Monotonic clock for `t`. Default `performance.now`. */
  monotonic?: () => number;
  /** Extra attempts after a model call throws a retryable error. Default 0. */
  maxRetries?: number;
  /**
   * Base of the exponential backoff between attempts: the wait before retry n is about
   * `retryDelayMs * 2^(n-1)` plus jitter, or the provider's `Retry-After` when it sent one. Default 0
   * (no wait), so the headless engine and its tests stay instant; the hall passes 1000.
   */
  retryDelayMs?: number;
  /** Waits for `ms`, rejects early when `signal` aborts. Tests inject it; default is a timer. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** Random source for the backoff jitter, in [0, 1). Default `Math.random`. */
  random?: () => number;
  /**
   * Called for every event as it is appended, in `seq` order. Events are raw: run them through
   * `redactEvent` before they are stored or shown outside the process.
   */
  onEvent?: (event: CouncilEvent) => void;
  /**
   * Called the moment a seat's event happens, in completion order, before the log has it. The log
   * itself stays in seat order (it is flushed once every seat has finished), so a live view that
   * wants to know when one seat is done listens here. Events have no `seq` yet; the same events
   * reach `onEvent` later with one. They are raw, like `onEvent`.
   */
  onProgress?: (event: LiveEvent) => void;
  /** Cuts every model call short. A streaming client closes its connection. */
  signal?: AbortSignal;
  /**
   * A streaming call reports its pieces as `call.delta` trace events, at most one per interval and
   * seat (the rest of a burst is joined into it). Default 60 ms; 0 reports every piece.
   */
  deltaIntervalMs?: number;
  /**
   * Continues a session that stopped (failed, was stopped, or was cut off by a reload) from its own log.
   * The same `sid`; `seq` and `t` go on after the last event. Every seat call the log already has an
   * answer for is kept and not asked again; the run goes on from the first missing one. The events must be
   * the ones `config` made; a log that does not fit it is refused with `resume_mismatch`.
   */
  resumeFrom?: readonly CouncilEvent[];
}

/** What a stopped session's log already holds, read once when a run is resumed. */
interface Prior {
  events: readonly CouncilEvent[];
  answers: Map<number, string>;
  revisions: Map<string, string>;
  critiques: Map<string, ScoreVote[]>;
  /** Highest attempt number seen for each call id. */
  attempts: Map<string, number>;
  marks: Set<string>;
  calls: number;
  referee: { text: string | null } | null;
  resumes: number;
}

const markOf = (type: string, round: number | null, phase: string | null) => `${type}|${round ?? ""}|${phase ?? ""}`;

function readPrior(
  events: readonly CouncilEvent[],
  config: { agentCount: number; rounds: number; seed: number },
): Prior {
  const first = events[0];
  const created = first?.type === "session.created" ? first : null;
  const shape = (created?.data.config ?? {}) as { agentCount?: unknown; rounds?: unknown };
  if (
    created === null ||
    created.data.seed !== config.seed ||
    shape.agentCount !== config.agentCount ||
    shape.rounds !== config.rounds
  ) {
    throw new CouncilError("resume_mismatch", "The saved log does not belong to this session");
  }
  const prior: Prior = {
    events,
    answers: new Map(),
    revisions: new Map(),
    critiques: new Map(),
    attempts: new Map(),
    marks: new Set(),
    calls: 0,
    referee: null,
    resumes: 0,
  };
  for (const event of events) {
    if (event.call !== null && event.att !== null) {
      prior.attempts.set(event.call, Math.max(prior.attempts.get(event.call) ?? 0, event.att));
    }
    const seat = typeof event.seat === "number" ? event.seat : null;
    switch (event.type) {
      case "session.completed":
        throw new CouncilError("resume_done", "The session already finished");
      case "session.resumed":
        prior.resumes += 1;
        break;
      case "call.started":
        prior.calls += 1;
        break;
      case "answer.submitted":
        if (seat !== null) prior.answers.set(seat, String(event.data.text));
        break;
      case "revision.submitted":
        if (seat !== null) prior.revisions.set(`${event.round}.${seat}`, String(event.data.text));
        break;
      case "critique.submitted":
        // A seat with no valid vote did not do its part; it is asked again.
        if (seat !== null && Array.isArray(event.data.votes) && event.data.votes.length > 0) {
          prior.critiques.set(`${event.round}.${seat}`, event.data.votes as ScoreVote[]);
        }
        break;
      case "referee.summary.completed":
        prior.referee = { text: String(event.data.text) };
        break;
      case "referee.summary.skipped":
      case "referee.summary.failed":
        prior.referee = { text: null };
        break;
      case "phase.started":
      case "phase.completed":
      case "scores.computed":
      case "ranking.final":
        prior.marks.add(markOf(event.type, event.round, event.phase));
        break;
      default:
        break;
    }
  }
  return prior;
}

/** Where a resumed run picks up: the phase that was open when the log ended, else nowhere in particular. */
function openPhase(events: readonly CouncilEvent[]): { round: number | null; phase: EventPhase | null } {
  const open = new Map<string, { round: number | null; phase: EventPhase | null }>();
  for (const event of events) {
    if (event.type === "phase.started") {
      open.set(`${event.round}.${event.phase}`, { round: event.round, phase: event.phase });
    } else if (event.type === "phase.completed") {
      open.delete(`${event.round}.${event.phase}`);
    }
  }
  return [...open.values()].at(-1) ?? { round: null, phase: null };
}

function normalizeProfile(value: string | null): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function checkCount(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
  code: string,
  label: string,
): number {
  const count = value ?? fallback;
  if (!Number.isInteger(count) || count < min || count > max) {
    throw new CouncilError(code, `${label} must be an integer from ${min} to ${max}`);
  }
  return count;
}

export function assertCouncilConfig(config: CouncilConfig): void {
  checkCount(
    config.agentCount,
    LIMITS.defaultAgents,
    LIMITS.minAgents,
    LIMITS.maxAgents,
    "agent_count",
    "agentCount",
  );
  checkCount(
    config.rounds,
    LIMITS.defaultRounds,
    LIMITS.minRounds,
    LIMITS.maxRounds,
    "rounds",
    "rounds",
  );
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

function callId(phase: Phase, round: number, seat: number | "hakem"): string {
  return `${phase}.${round}.${seat}`;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Longest wait a `Retry-After` can ask for. A provider asking for more is treated as down. */
export const MAX_RETRY_WAIT_MS = 60_000;

/**
 * A client marks an error it knows will not get better (`retryable: false`: bad key, bad request,
 * missing key) and may carry the provider's `retryAfterMs`. An error that says nothing is retried.
 */
export function isRetryable(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return true;
  return (error as { retryable?: unknown }).retryable !== false;
}

function retryAfterOf(error: unknown): number | null {
  if (typeof error !== "object" || error === null) return null;
  const value = (error as { retryAfterMs?: unknown }).retryAfterMs;
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

/** Waits `ms`; an abort ends the wait at once. */
export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("Cancelled"));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error("Cancelled"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function listIssues(issues: readonly string[]): string {
  return issues.join(", ");
}

export async function runCouncil(
  config: CouncilConfig,
  model: ModelClient,
  options: RunOptions = {},
): Promise<CouncilResult> {
  assertCouncilConfig(config);
  const agentCount = config.agentCount ?? LIMITS.defaultAgents;
  const rounds = config.rounds ?? LIMITS.defaultRounds;
  const limit = config.summarizeOverChars ?? LIMITS.summarizeOverChars;
  const profile = normalizeProfile(config.hakemProfileId);
  const maxRetries = Math.max(0, Math.floor(options.maxRetries ?? 0));
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? 0);
  const sleep = options.sleep ?? abortableSleep;
  const random = options.random ?? Math.random;
  const deltaInterval = Math.max(0, options.deltaIntervalMs ?? 60);
  const clock: Clock = {
    now: options.now ?? (() => Date.now()),
    monotonic: options.monotonic ?? (() => performance.now()),
  };
  const prior =
    options.resumeFrom !== undefined && options.resumeFrom.length > 0
      ? readPrior(options.resumeFrom, { agentCount, rounds, seed: config.seed })
      : null;
  const sid = prior ? (prior.events[0] as CouncilEvent).sid : (options.sid ?? newSessionId(clock.now()));
  const log = new EventLog(sid, clock, options.onEvent, prior?.events);
  const seats = Array.from({ length: agentCount }, (_, index) => index);
  const texts = new Map<number, string>();
  const critiques = new Map<number, Critique[]>();
  let callCount = prior?.calls ?? 0;
  let lastRanking: RankedSeat[] = seats.map((seat) => ({
    seat,
    median: 0,
    borda: 0,
    votes: 0,
  }));

  const emit = (draft: Draft) => {
    log.append([draft]);
  };
  /** A phase marker or result the log already has is not written twice when a run is resumed. */
  const emitOnce = (draft: Draft) => {
    if (prior?.marks.has(markOf(draft.type, draft.round, draft.phase))) return;
    emit(draft);
  };

  /**
   * A buffer whose drafts are stamped when they are pushed, so `ts` and `t` say when the event
   * happened even though the log gets the buffer later. Also tells `onProgress` right away.
   */
  const newBuffer = (): Draft[] => {
    const buffer: Draft[] = [];
    const push = buffer.push.bind(buffer);
    buffer.push = (...drafts: Draft[]): number => {
      for (const draft of drafts) {
        draft.at = log.stamp();
        options.onProgress?.(log.preview(draft));
      }
      return push(...drafts);
    };
    return buffer;
  };

  /**
   * One model call with retries. Events go to `buffer`, not the log, so that calls running in
   * parallel can be flushed in seat order and the log stays deterministic.
   */
  const callModel = async (
    buffer: Draft[],
    request: ModelRequest,
    wantedAttempt: number,
  ): Promise<{ response: ModelResponse; att: number; completed: number }> => {
    const call = callId(request.phase, request.round, request.seat);
    // A resumed call goes on counting after the attempts the log has: no two attempts share a number.
    const firstAttempt = Math.max(wantedAttempt, (prior?.attempts.get(call) ?? 0) + 1);
    let att = firstAttempt;
    for (;;) {
      const base = { round: request.round, phase: request.phase, seat: request.seat, call, att };
      const started = buffer.push({
        ...base,
        type: "call.started",
        data: { prompt: request.prompt, repair: request.repair === true },
      });
      callCount += 1;
      const startedAt = clock.monotonic();
      const latency = () => Math.max(0, Math.round(clock.monotonic() - startedAt));
      // A streaming client reports pieces; they become `call.delta` trace events, joined per interval.
      let heldText = "";
      let heldReasoning = "";
      // Everything the attempt streamed, kept whole: a call cut short keeps its partial reply on `call.failed`.
      let streamedText = "";
      let streamedReasoning = "";
      let ttftMs: number | null = null;
      let lastFlush: number | null = null;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const flushDeltas = () => {
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        if (heldText === "" && heldReasoning === "") return;
        buffer.push({
          ...base,
          type: "call.delta",
          parent: started - 1,
          data: {
            ...(heldText === "" ? {} : { text: heldText }),
            ...(heldReasoning === "" ? {} : { reasoning: heldReasoning }),
          },
        });
        heldText = "";
        heldReasoning = "";
        lastFlush = clock.monotonic();
      };
      const onDelta = (delta: ModelDelta) => {
        const text = delta.text ?? "";
        const reasoning = delta.reasoning ?? "";
        if (text === "" && reasoning === "") return;
        if (ttftMs === null) ttftMs = latency();
        heldText += text;
        heldReasoning += reasoning;
        streamedText += text;
        streamedReasoning += reasoning;
        const due = lastFlush === null || clock.monotonic() - lastFlush >= deltaInterval;
        if (due) flushDeltas();
        else if (timer === null) timer = setTimeout(flushDeltas, deltaInterval);
      };
      try {
        const response = await model.complete(request, {
          onDelta,
          ...(options.signal === undefined ? {} : { signal: options.signal }),
        });
        flushDeltas();
        const reasoning = (response.reasoning ?? streamedReasoning).trim();
        const completed = buffer.push({
          ...base,
          type: "call.completed",
          parent: started - 1,
          data: {
            chars: response.text.length,
            latencyMs: latency(),
            ...(ttftMs === null ? {} : { ttftMs }),
            ...(reasoning === "" ? {} : { reasoning }),
            ...(response.usage === undefined ? {} : { usage: response.usage }),
          },
        });
        return { response, att, completed: completed - 1 };
      } catch (error) {
        flushDeltas();
        const message = messageOf(error);
        // What streamed before the failure stays in the log: trace deltas are not kept, so this is the only copy.
        const partial = {
          ...(streamedText.trim() === "" ? {} : { partialText: streamedText }),
          ...(streamedReasoning.trim() === "" ? {} : { partialReasoning: streamedReasoning }),
        };
        const failed = buffer.push({
          ...base,
          type: "call.failed",
          parent: started - 1,
          data: { class: "error", message, latencyMs: latency(), ...partial },
        });
        // A stop is not a failure to retry: the call is recorded once and the run ends at once.
        if (options.signal?.aborted || att - firstAttempt >= maxRetries || !isRetryable(error)) {
          throw new CouncilError("call_failed", `${call} failed: ${message}`);
        }
        const done = att - firstAttempt;
        const retryAfter = retryAfterOf(error);
        // Provider's Retry-After wins; else 1x, 2x, 4x the base, +-25% jitter so seats do not retry in lockstep.
        const delayMs =
          retryAfter !== null
            ? Math.min(retryAfter, MAX_RETRY_WAIT_MS)
            : Math.round(retryDelayMs * 2 ** done * (0.75 + random() * 0.5));
        buffer.push({
          ...base,
          type: "call.retry",
          parent: failed - 1,
          data: { next: att + 1, of: firstAttempt + maxRetries, ...(delayMs > 0 ? { delayMs } : {}) },
        });
        if (delayMs > 0) {
          try {
            await sleep(delayMs, options.signal);
          } catch {
            throw new CouncilError("call_failed", `${call} failed: ${message}`);
          }
        }
        att += 1;
      }
    }
  };

  /**
   * Runs one task per seat at the same time. Buffers are flushed in seat order after all tasks
   * settle, so completion order never leaks into the log. The first failure (by seat) is rethrown.
   */
  const perSeat = async <T>(
    task: (seat: number, buffer: Draft[]) => Promise<T>,
  ): Promise<T[]> => {
    const buffers = seats.map(() => newBuffer());
    const settled = await Promise.allSettled(
      seats.map((seat) => task(seat, buffers[seat] as Draft[])),
    );
    for (const buffer of buffers) log.append(buffer);
    const values: T[] = [];
    for (const outcome of settled) {
      if (outcome.status === "rejected") throw outcome.reason;
      values.push(outcome.value);
    }
    return values;
  };

  const runReferee = async (winnerText: string) => {
    const buffer = newBuffer();
    const base = { round: rounds, phase: "referee" as const, seat: "hakem" as const };
    if (!profile || winnerText.length <= limit) {
      buffer.push({
        ...base,
        type: "referee.summary.skipped",
        data: { reason: profile ? "under_threshold" : "no_model" },
      });
      log.append(buffer);
      return null;
    }
    const call = callId("referee", rounds, "hakem");
    buffer.push({
      ...base,
      type: "referee.summary.started",
      call,
      data: { profile, chars: winnerText.length, threshold: limit },
    });
    const request = (repair: boolean, reason?: SummaryRejection): ModelRequest => ({
      phase: "referee",
      round: rounds,
      seat: "hakem",
      question: config.question,
      prompt:
        repair && reason !== undefined
          ? summaryRepairPrompt(config.question, winnerText, reason)
          : summaryPrompt(config.question, winnerText),
      sourceText: winnerText,
      hakemProfileId: profile,
      repair,
      ...(reason === undefined ? {} : { repairReason: reason }),
    });
    try {
      const first = await callModel(buffer, request(false), 1);
      let chosen = first.response.text.trim();
      let gate = summaryFaithful(winnerText, chosen);
      if (!gate.ok) {
        const reason = gate.reason;
        const failed = buffer.push({
          ...base,
          type: "parse.failed",
          call,
          att: first.att,
          parent: first.completed,
          data: { issues: [reason] },
        });
        buffer.push({
          ...base,
          type: "parse.repair",
          call,
          att: first.att + 1,
          parent: failed - 1,
          data: { reason },
        });
        const second = await callModel(buffer, request(true, reason), first.att + 1);
        chosen = second.response.text.trim();
        gate = summaryFaithful(winnerText, chosen);
        if (!gate.ok) {
          buffer.push({
            ...base,
            type: "parse.failed",
            call,
            att: second.att,
            parent: second.completed,
            data: { issues: [gate.reason] },
          });
        }
      }
      if (gate.ok) {
        buffer.push({
          ...base,
          type: "referee.summary.completed",
          call,
          data: { profile, text: chosen, chars: chosen.length },
        });
        return chosen;
      }
      buffer.push({
        ...base,
        type: "referee.summary.failed",
        call,
        data: { profile, reason: gate.reason },
      });
      return null;
    } catch (error) {
      buffer.push({
        ...base,
        type: "referee.summary.failed",
        call,
        data: { profile, reason: "call_failed", message: messageOf(error) },
      });
      return null;
    } finally {
      log.append(buffer);
    }
  };

  if (prior) {
    const where = openPhase(prior.events);
    emit({
      type: "session.resumed",
      round: where.round,
      phase: where.phase,
      seat: null,
      data: { from: prior.events.at(-1)?.seq ?? 0, times: prior.resumes + 1 },
    });
  } else {
    emit({
      type: "session.created",
      round: null,
      phase: null,
      seat: null,
      data: {
        config: {
          agentCount,
          rounds,
          hakemProfileId: profile,
          summarizeOverChars: limit,
        },
        question: config.question,
        seed: config.seed,
      },
    });
    emit({ type: "session.started", round: null, phase: null, seat: null, data: {} });
  }

  try {
    for (let round = 1; round <= rounds; round += 1) {
      const writing: Phase = round === 1 ? "answer" : "revise";
      emitOnce({ type: "phase.started", round, phase: writing, seat: null, data: {} });

      if (round === 1) {
        await perSeat(async (seat, buffer) => {
          const prompt = [
            `Question: ${config.question}`,
            "Write your own answer. Do not score anyone.",
          ].join("\n");
          const kept = prior?.answers.get(seat);
          if (kept !== undefined) {
            texts.set(seat, kept);
            return;
          }
          const call = callId("answer", round, seat);
          const base = { round, phase: "answer" as const, seat, call };
          const { response, att, completed } = await callModel(
            buffer,
            { phase: "answer", round, seat, question: config.question, prompt },
            1,
          );
          const text = response.text.trim();
          if (!text) {
            buffer.push({
              ...base,
              type: "parse.failed",
              att,
              parent: completed,
              data: { issues: ["empty_answer"] },
            });
            throw new CouncilError("empty_answer", `Seat ${seat + 1} returned an empty answer`);
          }
          const parsed = buffer.push({
            ...base,
            type: "parse.succeeded",
            att,
            parent: completed,
            data: {},
          });
          texts.set(seat, text);
          buffer.push({
            ...base,
            type: "answer.submitted",
            att,
            parent: parsed - 1,
            data: { text },
          });
        });
      } else {
        await perSeat(async (seat, buffer) => {
          const kept = prior?.revisions.get(`${round}.${seat}`);
          if (kept !== undefined) {
            texts.set(seat, kept);
            return;
          }
          const incoming = critiques.get(seat) as Critique[];
          const expected = incoming.map((item) => item.fromLabel);
          const previousText = texts.get(seat) as string;
          const prompt = [
            `Question: ${config.question}`,
            "Your previous answer:",
            previousText,
            "Critiques:",
            ...incoming.map((item) => `- ${item.fromLabel} score ${item.score}: ${item.issue}`),
            "Accept, partially accept, or reject each critique with a reason, then revise.",
          ].join("\n");
          const call = callId("revise", round, seat);
          const base = { round, phase: "revise" as const, seat, call };
          const request: ModelRequest = {
            phase: "revise",
            round,
            seat,
            question: config.question,
            prompt,
            previousText,
            critiques: incoming,
          };
          const first = await callModel(buffer, request, 1);
          let text = first.response.text.trim();
          let check = checkDecisions(first.response, expected);
          let last = first;
          if (check.issues.length > 0) {
            const failed = buffer.push({
              ...base,
              type: "parse.failed",
              att: first.att,
              parent: first.completed,
              data: { issues: check.issues },
            });
            buffer.push({
              ...base,
              type: "parse.repair",
              att: first.att + 1,
              parent: failed - 1,
              data: { reason: "missing_decisions" },
            });
            const reason = listIssues(check.issues);
            const second = await callModel(
              buffer,
              {
                ...request,
                prompt: `${prompt}\nYour reply is missing decisions (${reason}). Give accept, partial or reject plus a reason for every critique.`,
                repair: true,
                repairReason: reason,
              },
              first.att + 1,
            );
            last = second;
            text = second.response.text.trim() || text;
            const retry = checkDecisions(second.response, expected);
            const known = new Map<string, CritiqueDecision>();
            for (const decision of [...check.decisions, ...retry.decisions]) {
              known.set(decision.targetLabel, decision);
            }
            check = {
              decisions: expected.flatMap((label) => known.get(label) ?? []),
              issues: expected.filter((label) => !known.has(label)).map((label) => `missing_decision:${label}`),
            };
            if (check.issues.length > 0) {
              buffer.push({
                ...base,
                type: "parse.failed",
                att: second.att,
                parent: second.completed,
                data: { issues: check.issues },
              });
              throw new CouncilError(
                "missing_decisions",
                `Seat ${seat + 1} did not decide on every critique: ${listIssues(check.issues)}`,
              );
            }
          }
          const parsed = buffer.push({
            ...base,
            type: "parse.succeeded",
            att: last.att,
            parent: last.completed,
            data: {},
          });
          const revised = text || previousText;
          texts.set(seat, revised);
          buffer.push({
            ...base,
            type: "revision.submitted",
            att: last.att,
            parent: parsed - 1,
            data: {
              decisions: check.decisions,
              text: revised,
              diffRatio: diffRatio(previousText, revised),
            },
          });
        });
      }
      emitOnce({ type: "phase.completed", round, phase: writing, seat: null, data: {} });

      const labels = assignLabels(agentCount, mulberry32((config.seed + round * 997) >>> 0));
      const seatOfLabel = new Map<string, number>();
      seats.forEach((seat) => seatOfLabel.set(labelAt(labels, seat), seat));
      emitOnce({
        type: "phase.started",
        round,
        phase: "critique",
        seat: null,
        data: { labels: seats.map((seat) => ({ seat, label: labelAt(labels, seat) })) },
      });

      const critiqued = await perSeat(async (seat, buffer) => {
        const ownLabel = labelAt(labels, seat);
        const kept = prior?.critiques.get(`${round}.${seat}`);
        if (kept !== undefined) return { seat, votes: kept };
        const targets = seats
          .filter((other) => other !== seat)
          .map((other) => ({ seat: other, label: labelAt(labels, other) }));
        const prompt = [
          "Score every other answer from 1 to 10. Do not score yourself.",
          `Your label is ${ownLabel}.`,
          ...targets.map((target) => `Label ${target.label}:\n${texts.get(target.seat) as string}`),
          'Reply with a JSON array of {"targetLabel","score","issue"}.',
        ].join("\n");
        const call = callId("critique", round, seat);
        const base = { round, phase: "critique" as const, seat, call };
        const targetLabels = targets.map((target) => target.label);
        const request: ModelRequest = {
          phase: "critique",
          round,
          seat,
          question: config.question,
          prompt,
          targets,
          ownLabel,
        };
        let last = await callModel(buffer, request, 1);
        let check = checkScores(last.response, ownLabel, targetLabels);
        // A repair call is paid with the user's own key (BYOK), so it only runs when a target
        // label has no valid vote. Self, unknown, duplicate and extra rows are dropped without one.
        if (check.votes.length < targetLabels.length) {
          // One repair (analysis §12). Valid votes from the first reply are kept; the repair
          // only fills labels that are still missing. What is still invalid after it is dropped.
          const failed = buffer.push({
            ...base,
            type: "parse.failed",
            att: last.att,
            parent: last.completed,
            data: { issues: check.issues },
          });
          buffer.push({
            ...base,
            type: "parse.repair",
            att: last.att + 1,
            parent: failed - 1,
            data: { reason: "invalid_scores" },
          });
          const reason = listIssues(check.issues);
          last = await callModel(
            buffer,
            {
              ...request,
              prompt: `${prompt}\nYour reply had invalid scores (${reason}). Give exactly one score from 1 to 10 plus an issue for every other label, and none for your own.`,
              repair: true,
              repairReason: reason,
            },
            last.att + 1,
          );
          const retry = checkScores(last.response, ownLabel, targetLabels);
          const known = new Map<string, ScoreVote>();
          for (const vote of [...check.votes, ...retry.votes]) {
            if (!known.has(vote.targetLabel)) known.set(vote.targetLabel, vote);
          }
          const missing = targetLabels.filter((label) => !known.has(label));
          check = {
            votes: targetLabels.flatMap((label) => known.get(label) ?? []),
            issues: [
              ...retry.issues.filter((issue) => !issue.startsWith("missing_score:")),
              ...missing.map((label) => `missing_score:${label}`),
            ],
          };
        }
        // The vote set is complete when every target label has a valid vote. Dropped rows stay
        // visible on the event as a warning.
        const complete = check.votes.length === targetLabels.length;
        const parsed = buffer.push(
          complete
            ? {
                ...base,
                type: "parse.succeeded",
                att: last.att,
                parent: last.completed,
                data: check.issues.length === 0 ? {} : { dropped: check.issues },
              }
            : {
                ...base,
                type: "parse.failed",
                att: last.att,
                parent: last.completed,
                data: { issues: check.issues },
              },
        );
        buffer.push({
          ...base,
          type: "critique.submitted",
          att: last.att,
          parent: parsed - 1,
          data: { voterLabel: ownLabel, votes: check.votes },
        });
        return { seat, votes: check.votes };
      });
      emitOnce({ type: "phase.completed", round, phase: "critique", seat: null, data: {} });

      const votes: Vote[] = [];
      const nextCritiques = new Map<number, Critique[]>();
      for (const seat of seats) nextCritiques.set(seat, []);
      for (const row of critiqued) {
        for (const vote of row.votes) {
          const target = seatOfLabel.get(vote.targetLabel) as number;
          votes.push({ voterSeat: row.seat, targetSeat: target, score: vote.score });
          nextCritiques.get(target)?.push({
            fromSeat: row.seat,
            fromLabel: labelAt(labels, row.seat),
            score: vote.score,
            issue: vote.issue || "No specific issue given",
          });
        }
      }
      critiques.clear();
      for (const [seat, list] of nextCritiques) critiques.set(seat, list);

      // Quorum: a ranking needs valid votes from at least two seats. Without it every median is
      // 0 and the order would silently fall back to seat number.
      const voters = critiqued.filter((row) => row.votes.length > 0).length;
      if (voters < QUORUM) {
        throw new CouncilError(
          "no_quorum",
          `Round ${round}: only ${voters} of ${agentCount} seats gave valid scores; at least ${QUORUM} are needed`,
        );
      }

      emitOnce({ type: "phase.started", round, phase: "score", seat: null, data: {} });
      lastRanking = rankSeats(seats, votes);
      emitOnce({
        type: "scores.computed",
        round,
        phase: "score",
        seat: null,
        data: {
          round,
          table: lastRanking,
          w: kendallW(seats, votes),
          voteCount: votes.length,
        },
      });
      emitOnce({
        type: "phase.completed",
        round,
        phase: "score",
        seat: null,
        data: { survivors: lastRanking.map((row) => row.seat) },
      });
    }

    const winner = lastRanking[0] as RankedSeat;
    const winnerText = texts.get(winner.seat) as string;
    emitOnce({
      type: "ranking.final",
      round: rounds,
      phase: "score",
      seat: null,
      data: {
        ranking: lastRanking,
        winnerSeat: winner.seat,
        why: whyWinner(winner.seat, winner.median, "en"),
      },
    });

    const winnerSummary = prior?.referee ? prior.referee.text : await runReferee(winnerText);
    const summaryUsed = winnerSummary !== null;
    emit({
      type: "session.completed",
      round: rounds,
      phase: null,
      seat: null,
      data: { ranking: lastRanking, winnerSeat: winner.seat, summaryUsed },
    });

    return {
      sid,
      winnerSeat: winner.seat,
      winnerText,
      winnerSummary,
      summaryUsed,
      whyEn: whyWinner(winner.seat, winner.median, "en"),
      whyTr: whyWinner(winner.seat, winner.median, "tr"),
      ranking: lastRanking,
      ordered: lastRanking.map((row) => ({
        seat: row.seat,
        text: texts.get(row.seat) as string,
        median: row.median,
        borda: row.borda,
      })),
      events: log.events,
      callCount,
    };
  } catch (error) {
    const failure =
      error instanceof CouncilError
        ? error
        : new CouncilError("internal", messageOf(error));
    emit({
      type: "session.failed",
      round: null,
      phase: null,
      seat: null,
      data: { code: failure.code, message: failure.message },
    });
    failure.events = log.events;
    throw failure;
  }
}
