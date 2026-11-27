// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AmbientStage } from "./AmbientStage.tsx";
import { AMBIENT_SCENARIOS } from "./script";
import { ambientFrame, BEAT } from "./timeline";

afterEach(cleanup);

const scenario = AMBIENT_SCENARIOS[0]!;

function frameAt(offset: number) {
  let at = 0;
  while (ambientFrame(scenario, "en", at, 4).phase !== "revising") at += 10;
  return ambientFrame(scenario, "en", at + offset, 4);
}

describe("AmbientStage revision", () => {
  it("holds no unseen room in the middle of a line while an insertion is typed", () => {
    const frame = frameAt(BEAT.struck + BEAT.reviseGap + 600);
    const { container } = render(<AmbientStage frame={frame} layout="wide" label="demo" paused={false} />);
    for (const text of container.querySelectorAll(".ambient__text")) {
      for (const unseen of text.querySelectorAll(".ambient__unseen")) {
        // Anything held back sits after the last visible word.
        expect(unseen.nextElementSibling).toBeNull();
      }
    }
  });

  it("keeps a strip for the notes on every card, even with none yet", () => {
    const frame = frameAt(1);
    const { container } = render(<AmbientStage frame={frame} layout="stack" label="demo" paused={false} />);
    expect(container.querySelectorAll(".ambient__card")).toHaveLength(4);
    expect(container.querySelectorAll(".ambient__card > .ambient__notes")).toHaveLength(4);
  });
});
