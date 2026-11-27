import * as v from "valibot";
import { LIMITS } from "@/core/types";

/**
 * What the composer remembers between visits (ui-ux-v2 §5.2): which model sits in which seat, how
 * many agents and rounds, and the referee choice. It holds model *ids*, never a key and never the
 * question: the question belongs to the session record alone.
 */
const ModelRef = v.pipe(v.string(), v.regex(/^m-[a-z0-9]{1,37}$/, "bad model id"));

export const ComposerRecordSchema = v.strictObject({
  version: v.literal(1),
  agentCount: v.pipe(v.number(), v.integer(), v.minValue(LIMITS.minAgents), v.maxValue(LIMITS.maxAgents)),
  rounds: v.pipe(v.number(), v.integer(), v.minValue(LIMITS.minRounds), v.maxValue(LIMITS.maxRounds)),
  /** One slot per possible seat; `null` is an empty seat. */
  seatModelIds: v.pipe(v.array(v.nullable(ModelRef)), v.maxLength(LIMITS.maxAgents)),
  /** `unset` is the no-choice state of K-0012; `none` is "no referee"; anything else is a model id. */
  referee: v.union([v.literal("unset"), v.literal("none"), ModelRef]),
});
export type ComposerRecord = v.InferOutput<typeof ComposerRecordSchema>;

/** A stored composer record, or `null` when there is none or it does not fit the schema. */
export function parseComposer(raw: unknown): ComposerRecord | null {
  const parsed = v.safeParse(ComposerRecordSchema, raw);
  return parsed.success ? parsed.output : null;
}
