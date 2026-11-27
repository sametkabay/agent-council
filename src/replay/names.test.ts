import { describe, expect, it } from "vitest";
import { demoConfig } from "@/hall/demo";
import { namesFromConfig } from "./names";

describe("names from a config", () => {
  it("reads the model of each seat and of the referee", () => {
    const names = namesFromConfig(demoConfig(3, 2, "en"));
    expect(names.seats).toHaveLength(3);
    expect(names.seats.every((name) => name !== "")).toBe(true);
    expect(names.referee).toBeNull();
  });

  it("prefers the label the model had in the library, then the model id", () => {
    const config = demoConfig(3, 2, "en");
    const labelled = {
      ...config,
      profiles: config.profiles.map((profile, index) => (index === 0 ? { ...profile, label: "My GPT" } : { ...profile, label: undefined })),
    };
    const names = namesFromConfig(labelled as typeof config);
    expect(names.seats[0]).toBe("My GPT");
    expect(names.seats[1]).toBe(config.profiles[1]!.model);
  });

  it("is empty when the file carried no config", () => {
    expect(namesFromConfig(null)).toEqual({ seats: [], referee: null });
    expect(namesFromConfig(undefined)).toEqual({ seats: [], referee: null });
  });
});
