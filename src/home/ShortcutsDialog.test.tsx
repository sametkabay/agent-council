// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { translate, type MessageKey } from "@/i18n";
import { installDialogPolyfill } from "@/testing/domHelpers";
import { ShortcutsDialog } from "./ShortcutsDialog";

beforeEach(installDialogPolyfill);
afterEach(cleanup);

const t = (key: MessageKey) => translate("en", key);

describe("ShortcutsDialog", () => {
  it("renders nothing while closed", () => {
    render(<ShortcutsDialog t={t} open={false} singleKeys onClose={() => {}} />);
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("lists every shortcut with its scope, modifier ones first", () => {
    render(<ShortcutsDialog t={t} open singleKeys onClose={() => {}} />);
    const rows = within(screen.getByRole("table")).getAllByRole("row");
    expect(rows.map((row) => row.querySelector("th")?.textContent)).toEqual([
      "Start the council",
      "Open Settings",
      "Close the open dialog, drawer or list",
      "Go to the question",
      "New session",
      "History",
      "This list",
      "Replay: play or pause",
      "Replay: one step back or forward",
    ]);
    expect(within(rows[0]!).getByText("↵")).toBeTruthy();
    expect(within(rows[3]!).getByText("/").tagName).toBe("KBD");
    expect(within(rows[0]!).getByText("In the composer")).toBeTruthy();
    expect(within(rows[3]!).getByText("Single key")).toBeTruthy();
  });

  it("says single keys are on, or that they are off and where to turn them on", () => {
    const { rerender } = render(<ShortcutsDialog t={t} open singleKeys onClose={() => {}} />);
    expect(screen.getByRole("note").textContent).toContain("work outside text fields");
    rerender(<ShortcutsDialog t={t} open singleKeys={false} onClose={() => {}} />);
    expect(screen.getByRole("note").textContent).toContain("are off");
  });

  it("offers the demo only when it can be watched from here", () => {
    const watch = vi.fn();
    const { rerender } = render(<ShortcutsDialog t={t} open singleKeys onClose={() => {}} />);
    expect(screen.queryByRole("button", { name: "Watch the demo" })).toBeNull();
    rerender(<ShortcutsDialog t={t} open singleKeys onClose={() => {}} onWatchDemo={watch} />);
    fireEvent.click(screen.getByRole("button", { name: "Watch the demo" }));
    expect(watch).toHaveBeenCalledTimes(1);
  });

  it("closes from its close button", () => {
    const close = vi.fn();
    render(<ShortcutsDialog t={t} open singleKeys onClose={close} />);
    fireEvent.click(screen.getByRole("button", { name: "Close the shortcut list" }));
    expect(close).toHaveBeenCalled();
  });
});
