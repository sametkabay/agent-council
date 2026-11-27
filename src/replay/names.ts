import type { CouncilProfileConfig } from "@/core/config";

/**
 * Name per seat and the referee's name, from a stored or imported config: the library label the
 * model had when the session started, else the model id. Empty when unknown.
 */
export function namesFromConfig(config: CouncilProfileConfig | null | undefined): { seats: string[]; referee: string | null } {
  if (!config) return { seats: [], referee: null };
  const model = (id: string) => {
    const profile = config.profiles.find((candidate) => candidate.id === id);
    return profile?.label?.trim() || profile?.model || "";
  };
  const refereeId = config.referee.profileId;
  return { seats: config.defaults.seats.map(model), referee: refereeId === null ? null : model(refereeId) || null };
}
