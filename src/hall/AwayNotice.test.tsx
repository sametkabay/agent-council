/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { translate, type MessageKey } from "@/i18n";
import { AWAY_NOTICE_MS, AwayNotice } from "./AwayNotice.tsx";

const t = (key: MessageKey) => translate("en", key);

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("AwayNotice", () => {
  it("shows the retried-calls copy and dismisses on the button", () => {
    const onDismiss = vi.fn();
    render(<AwayNotice t={t} onDismiss={onDismiss} />);
    expect(screen.getByTestId("away-notice").textContent).toMatch(/being retried/);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("hides itself after a few seconds", () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(<AwayNotice t={t} onDismiss={onDismiss} />);
    vi.advanceTimersByTime(AWAY_NOTICE_MS - 1);
    expect(onDismiss).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
