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

  it("is empty when the file carried no config", () => {
    expect(namesFromConfig(null)).toEqual({ seats: [], referee: null });
    expect(namesFromConfig(undefined)).toEqual({ seats: [], referee: null });
  });
});
