import type { CouncilProfileConfig } from "@/core/config";

/** Model name per seat and the referee's model, from a stored or imported config. Empty when unknown. */
export function namesFromConfig(config: CouncilProfileConfig | null | undefined): { seats: string[]; referee: string | null } {
  if (!config) return { seats: [], referee: null };
  const model = (id: string) => config.profiles.find((profile) => profile.id === id)?.model ?? "";
  const refereeId = config.referee.profileId;
  return { seats: config.defaults.seats.map(model), referee: refereeId === null ? null : model(refereeId) || null };
}
