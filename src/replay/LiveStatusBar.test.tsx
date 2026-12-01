// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LiveStatusBar } from "./LiveStatusBar";

afterEach(cleanup);

describe("the live status line (ui-ux-v4 §4.1)", () => {
  it("has no error chip and no waiting line while nothing failed and nobody keeps the others waiting", () => {
    render(<LiveStatusBar locale="en" text="Round 1/2 · Answer · 1/3 seats done" />);
    expect(document.querySelector(".statusbar__error")).toBeNull();
    expect(document.querySelector(".statusbar__slow")).toBeNull();
  });

  it("counts a failed seat apart, as a chip that takes the reader to it", () => {
    const onErrors = vi.fn();
    render(<LiveStatusBar locale="tr" text="Tur 1/2 · Cevap · 3 koltuktan 0'ı bitti" errors={1} onErrors={onErrors} />);
    const chip = screen.getByRole("button", { name: "1 hata" });
    expect(chip.getAttribute("title")).toBe("Hatalı koltuğa git");
    fireEvent.click(chip);
    expect(onErrors).toHaveBeenCalledTimes(1);
  });

  it("says how many seats failed in the plural", () => {
    render(<LiveStatusBar locale="en" text="…" errors={2} />);
    expect(screen.getByRole("button", { name: "2 errors" })).toBeTruthy();
  });

  it("names the seat the others wait for, and opens it in the reader", () => {
    const onRead = vi.fn();
    render(<LiveStatusBar locale="tr" text="…" slow={{ text: "Sedir bekleniyor · 0:15", onRead }} />);
    expect(screen.getByText("Sedir bekleniyor · 0:15")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Okuyucu'da aç" }));
    expect(onRead).toHaveBeenCalledTimes(1);
  });
});
