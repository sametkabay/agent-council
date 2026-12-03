/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LazyScreenBoundary } from "./LazyScreenBoundary.tsx";

function Boom(): never {
  throw new Error("chunk gone");
}

describe("LazyScreenBoundary", () => {
  it("offers Reload instead of leaving a blank tree", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const t = (key: string) =>
      ({
        chunkLoadTitle: "This screen failed to load",
        chunkLoadBody: "A part of the app is missing.",
        chunkLoadReload: "Reload",
      })[key] ?? key;

    render(
      <LazyScreenBoundary t={t}>
        <Boom />
      </LazyScreenBoundary>,
    );

    expect(screen.getByTestId("chunk-load-error")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reload" })).toBeTruthy();
    expect(screen.getByText("This screen failed to load")).toBeTruthy();
    spy.mockRestore();
  });
});
