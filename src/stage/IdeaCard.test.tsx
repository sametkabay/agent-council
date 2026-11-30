// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { IdeaCard } from "./IdeaCard";
import { SeatUnit } from "./SeatUnit";
import { StatusChip } from "./StatusChip";
import { TableCenter } from "./TableCenter";
import { Brain } from "lucide-react";

afterEach(cleanup);

/** jsdom has no layout: give the body a scroll height and a client height by hand. */
function sized(el: HTMLElement, scrollHeight: number, clientHeight: number) {
  Object.defineProperty(el, "scrollHeight", { configurable: true, get: () => scrollHeight });
  Object.defineProperty(el, "clientHeight", { configurable: true, get: () => clientHeight });
}

const body = () => document.querySelector<HTMLElement>(".idea-card__body")!;

describe("IdeaCard", () => {
  it("has a body of a fixed number of lines, whatever the text", () => {
    render(<IdeaCard seat={0} lines={6}>Short</IdeaCard>);
    expect(document.querySelector<HTMLElement>(".idea-card")!.style.getPropertyValue("--lines")).toBe("6");
  });

  it("follows the last line while text streams, and goes back to the top when it is done", () => {
    const { rerender } = render(
      <IdeaCard seat={0} lines={4} follow>
        a
      </IdeaCard>,
    );
    sized(body(), 400, 100);
    rerender(
      <IdeaCard seat={0} lines={4} follow>
        ab
      </IdeaCard>,
    );
    expect(body().scrollTop).toBe(400);
    expect(body().dataset.masked).toBe("true");
    rerender(<IdeaCard seat={0} lines={4}>ab</IdeaCard>);
    expect(body().scrollTop).toBe(0);
    expect(body().dataset.masked).toBe("false");
  });

  it("stops following when the user scrolls up, and Jump to end brings it back", () => {
    const { rerender } = render(
      <IdeaCard seat={0} lines={4} follow scrollable jumpLabel="Jump to end">
        a
      </IdeaCard>,
    );
    sized(body(), 400, 100);
    rerender(
      <IdeaCard seat={0} lines={4} follow scrollable jumpLabel="Jump to end">
        ab
      </IdeaCard>,
    );
    body().scrollTop = 50;
    fireEvent.scroll(body());
    rerender(
      <IdeaCard seat={0} lines={4} follow scrollable jumpLabel="Jump to end">
        abc
      </IdeaCard>,
    );
    // The user's place is kept while more text arrives.
    expect(body().scrollTop).toBe(50);
    fireEvent.click(screen.getByRole("button", { name: "Jump to end" }));
    expect(body().scrollTop).toBe(400);
    expect(screen.queryByRole("button", { name: "Jump to end" })).toBeNull();
  });

  it("a detach does not outlive the stream: the next stream follows from the start", () => {
    const card = (follow: boolean, text: string) => (
      <IdeaCard seat={0} lines={4} follow={follow} scrollable jumpLabel="Jump to end">
        {text}
      </IdeaCard>
    );
    const { rerender } = render(card(true, "a"));
    sized(body(), 400, 100);
    rerender(card(true, "ab"));
    body().scrollTop = 50;
    fireEvent.scroll(body());
    rerender(card(true, "abc"));
    expect(screen.getByRole("button", { name: "Jump to end" })).not.toBeNull();
    // The text is done, then a revision streams in.
    rerender(card(false, "abc"));
    rerender(card(true, "abcd"));
    expect(screen.queryByRole("button", { name: "Jump to end" })).toBeNull();
    expect(body().scrollTop).toBe(400);
  });
});

describe("SeatUnit", () => {
  it("joins the avatar to the card on the ring, and puts the header above the card on a phone", () => {
    const { rerender } = render(<SeatUnit seat={1} name="Birch" layout="ring" lines={6} unitTestId="unit" />);
    expect(document.querySelector(".idea-card .seat-unit__avatar")).not.toBeNull();
    rerender(<SeatUnit seat={1} name="Birch" layout="stack" lines={4} unitTestId="unit" />);
    expect(document.querySelector(".idea-card .seat-unit__avatar")).toBeNull();
    expect(screen.getByTestId("unit").firstElementChild!.className).toBe("seat-unit__head");
  });

  it("shortens a long model name in the middle and keeps the full one in the title", () => {
    render(<SeatUnit seat={0} name="Seat 1" model="evren/qwen3.8-flash-next-preview-2026" layout="ring" lines={6} />);
    const model = document.querySelector<HTMLElement>(".seat-unit__model")!;
    expect(model.title).toBe("evren/qwen3.8-flash-next-preview-2026");
    expect(model.textContent!.length).toBeLessThanOrEqual(22);
    expect(model.textContent!.startsWith("evren/")).toBe(false);
  });

  it("on the ring the name is cut to its column's room, and keeps its end (AGE-196, AGE-202)", () => {
    render(<SeatUnit seat={0} name="Amber" model="evren/qwen3.8-flash-next" layout="ring" lines={6} />);
    const model = document.querySelector<HTMLElement>(".seat-unit__model")!;
    expect(model.textContent).toBe("qwen3.…lash-next");
    expect(model.title).toBe("evren/qwen3.8-flash-next");
  });

  it("marks a failed seat with a ! on the avatar, not by colour alone", () => {
    render(<SeatUnit seat={0} name="Seat 1" layout="ring" lines={6} failed />);
    expect(document.querySelector(".seat-unit__alert")!.textContent).toBe("!");
  });
});

describe("StatusChip and TableCenter", () => {
  it("says the state in words next to its icon, and a reader's chip names the owner's glyph", () => {
    render(<StatusChip status="reading" label="Reading" from={1} />);
    expect(document.querySelector(".status-chip")!.textContent).toBe("Reading←▲");
  });

  it("shows the phase large with its round", () => {
    render(<TableCenter phase="Thinking" icon={Brain} round="Round 1 / 2" layout="table" testId="tc" />);
    expect(screen.getByTestId("tc").textContent).toBe("ThinkingRound 1 / 2");
  });
});
