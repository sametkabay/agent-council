// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { translate, type Locale, type MessageKey } from "@/i18n";
import type { SessionListItem } from "@/storage/db";
import { installDialogPolyfill } from "@/testing/domHelpers";
import { ToastProvider } from "@/ui/Toast";
import { HistoryDrawer, type HistoryDrawerProps } from "./HistoryDrawer";

const NOW = new Date(2026, 10, 27, 15, 30).getTime();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const items: SessionListItem[] = [
  { sid: "a", createdAt: NOW - HOUR, question: "Which database for the cache?", status: "completed", winnerSeat: 1, winnerLabel: "GPT-4.1" },
  { sid: "b", createdAt: NOW - 3 * DAY, question: "Rewrite it in Rust?", status: "failed", winnerSeat: null, winnerLabel: null },
  { sid: "c", createdAt: NOW - 40 * DAY, question: "İstanbul'da hangi semt?", status: "completed", winnerSeat: 0, winnerLabel: "Claude" },
];

beforeEach(installDialogPolyfill);
afterEach(cleanup);

function setup(over: Partial<HistoryDrawerProps> = {}, locale: Locale = "en") {
  const props: HistoryDrawerProps = {
    t: (key: MessageKey, vars?: Record<string, string | number>) => translate(locale, key, vars),
    locale,
    open: true,
    onClose: vi.fn(),
    items,
    now: NOW,
    error: null,
    onDismissError: vi.fn(),
    onOpen: vi.fn(),
    onReplay: vi.fn(),
    onExport: vi.fn(async () => true),
    onDelete: vi.fn(async () => undefined),
    onSample: vi.fn(),
    onImport: vi.fn(),
    ...over,
  };
  const ui = (open: boolean) => (
    <ToastProvider closeLabel="Dismiss">
      <HistoryDrawer {...props} open={open} />
    </ToastProvider>
  );
  const view = render(ui(props.open));
  return Object.assign(props, { setOpen: (open: boolean) => view.rerender(ui(open)) });
}

const rows = () => screen.getAllByRole("listitem").filter((row) => row.classList.contains("hd__row"));


/** Opens the "⋯" of the row asked about and chooses one of its actions. */
function rowMenu(question: string, action: string) {
  fireEvent.click(within(screen.getByRole("group", { name: question })).getByRole("button", { name: "More actions" }));
  fireEvent.click(screen.getByRole("button", { name: action }));
}

describe("HistoryDrawer", () => {
  it("says the sessions are kept in memory when storage is unavailable", () => {
    setup({ storageUnavailable: true });
    const notice = screen.getByText("This browser does not allow local storage. Models and history are lost when this tab closes.");
    expect(notice.closest(".banner")?.getAttribute("role")).toBe("status");
  });

  it("shows no storage notice when storage is available", () => {
    setup();
    expect(screen.queryByText(/does not allow local storage/)).toBeNull();
  });

  it("is a titled drawer with the search first, the import, the pinned sample, then the sessions by day", () => {
    setup();
    const drawer = document.querySelector("dialog.hd") as HTMLDialogElement;
    expect(drawer.open).toBe(true);
    expect(within(drawer).getByRole("heading", { name: "History" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("searchbox", { name: "Search questions" }));
    expect(screen.getByRole("button", { name: "Import a record (.json)" })).toBeTruthy();
    const sample = screen.getByRole("button", { name: /Sample record \(demo replay\)/ });
    // The sample comes before every group.
    const headings = screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent);
    expect(headings).toEqual(["Today", "This week", "Earlier"]);
    expect(sample.compareDocumentPosition(screen.getByRole("heading", { name: "Today" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("each row shows the question, how long ago, the winner and a status that says it in words", () => {
    setup();
    const [first, second, third] = rows();
    expect(first?.textContent).toContain("Which database for the cache?");
    expect(first?.textContent).toContain("1 hour ago");
    expect(first?.textContent).toContain("Winner: GPT-4.1");
    expect(first?.textContent).toContain("Completed");
    expect(second?.textContent).toContain("3 days ago");
    expect(second?.textContent).toContain("Failed");
    expect(second?.textContent).not.toContain("Winner");
    expect(third?.textContent).toMatch(/2026/);
  });

  it("speaks Turkish", () => {
    setup({}, "tr");
    expect(screen.getByRole("heading", { name: "Geçmiş" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Bugün" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Bu hafta" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Daha eski" })).toBeTruthy();
    expect(rows()[0]?.textContent).toContain("1 saat önce");
    expect(rows()[0]?.textContent).toContain("Kazanan: GPT-4.1");
    expect(rows()[1]?.textContent).toContain("Başarısız");
  });

  it("the search narrows the list by question, folds İ and i, and says when nothing matches", () => {
    setup();
    const box = screen.getByRole("searchbox", { name: "Search questions" });
    fireEvent.change(box, { target: { value: "istanbul" } });
    expect(rows().map((row) => row.textContent)).toEqual([expect.stringContaining("İstanbul")]);
    expect(document.querySelector(".ins-sr")?.textContent).toBe("1 sessions");
    fireEvent.change(box, { target: { value: "zzz" } });
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
    expect(screen.getByText("No session matches “zzz”.")).toBeTruthy();
    fireEvent.change(box, { target: { value: "" } });
    expect(rows()).toHaveLength(3);
  });

  it("an empty store says so; the sample and the import stay", () => {
    setup({ items: [] });
    expect(screen.getByText("No saved sessions yet")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Sample record/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Import a record (.json)" })).toBeTruthy();
  });

  it("an empty store has one way to the sample: the pinned row, not a second button (B26)", () => {
    const props = setup({ items: [] });
    const empty = document.querySelector(".empty-state") as HTMLElement;
    expect(within(empty).queryByRole("button")).toBeNull();
    expect(screen.queryByRole("button", { name: "Watch the sample" })).toBeNull();
    const rows = screen.getAllByRole("button", { name: /Sample record/ });
    expect(rows).toHaveLength(1);
    fireEvent.click(rows[0] as HTMLElement);
    expect(props.onSample).toHaveBeenCalledTimes(1);
  });

  it("the empty store has no second sample button in Turkish either", () => {
    setup({ items: [] }, "tr");
    expect(within(document.querySelector(".empty-state") as HTMLElement).queryByRole("button")).toBeNull();
    expect(screen.getAllByRole("button", { name: /Örnek kayıt/ })).toHaveLength(1);
  });

  it("a store with sessions offers no Watch-the-sample action in the list", () => {
    setup();
    expect(document.querySelector(".empty-state")).toBeNull();
    expect(screen.queryByRole("button", { name: "Watch the sample" })).toBeNull();
  });

  it("a search with no match keeps its own message and no empty-state action", () => {
    setup();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search questions" }), { target: { value: "zzz" } });
    expect(document.querySelector(".empty-state")).toBeNull();
    expect(screen.queryByRole("button", { name: "Watch the sample" })).toBeNull();
    expect(screen.getByText("No session matches “zzz”.")).toBeTruthy();
  });

  it("while the store is read it shows no empty message", () => {
    setup({ items: null });
    expect(screen.queryByText("No saved sessions yet")).toBeNull();
    expect(document.querySelector(".hd__loading")?.getAttribute("aria-busy")).toBe("true");
  });

  it("the question opens the result; the row actions replay and export, and are named by their row", async () => {
    const props = setup();
    fireEvent.click(screen.getByRole("button", { name: /Which database for the cache\?/ }));
    expect(props.onOpen).toHaveBeenCalledWith("a");
    const group = screen.getByRole("group", { name: "Rewrite it in Rust?" });
    fireEvent.click(within(group).getByRole("button", { name: "Replay" }));
    expect(props.onReplay).toHaveBeenCalledWith("b");
    rowMenu("Rewrite it in Rust?", "Export");
    expect(props.onExport).toHaveBeenCalledWith("b");
    expect(await screen.findByText("Record downloaded (.json)")).toBeTruthy();
  });

  it("the export toast waits for the download: no success while it runs, an error when it fails (N2)", async () => {
    let finish: (ok: boolean) => void = () => {};
    setup({ onExport: vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve))) });
    rowMenu("Rewrite it in Rust?", "Export");
    await Promise.resolve();
    expect(screen.queryByText("Record downloaded (.json)")).toBeNull();
    finish(false);
    expect(await screen.findByText("The record could not be exported.")).toBeTruthy();
    expect(screen.queryByText("Record downloaded (.json)")).toBeNull();
  });

  it("a rejected export says it failed, not that it was downloaded", async () => {
    setup({ onExport: vi.fn(async () => Promise.reject(new Error("idb"))) });
    rowMenu("Rewrite it in Rust?", "Export");
    expect(await screen.findByText("The record could not be exported.")).toBeTruthy();
    expect(screen.queryByText("Record downloaded (.json)")).toBeNull();
  });

  it("each row says what its actions do: Open and Replay are labelled, Export and Delete wait behind ⋯ (B26)", () => {
    const props = setup();
    const group = screen.getByRole("group", { name: "Rewrite it in Rust?" });
    expect(within(group).getAllByRole("button").map((button) => button.textContent || button.getAttribute("aria-label"))).toEqual(["Open", "Replay", "More actions"]);
    fireEvent.click(within(group).getByRole("button", { name: "Open" }));
    expect(props.onOpen).toHaveBeenCalledWith("b");
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
    fireEvent.click(within(group).getByRole("button", { name: "More actions" }));
    expect(screen.getByRole("button", { name: "Export" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete" })).toBeTruthy();
    expect(within(screen.getByRole("dialog", { name: "More actions" })).queryByRole("button", { name: "Replay" })).toBeNull();
  });

  it("on a phone the row opens the result and ⋯ holds Replay, Export and Delete", () => {
    const media = globalThis.matchMedia;
    globalThis.matchMedia = ((query: string) => ({ matches: query.includes("max-width: 639px"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof globalThis.matchMedia;
    try {
      const props = setup();
      const group = screen.getByRole("group", { name: "Rewrite it in Rust?" });
      expect(within(group).getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual(["More actions"]);
      rowMenu("Rewrite it in Rust?", "Replay");
      expect(props.onReplay).toHaveBeenCalledWith("b");
    } finally {
      globalThis.matchMedia = media;
    }
  });

  it("the sample record opens the demo replay", () => {
    const props = setup();
    fireEvent.click(screen.getByRole("button", { name: /Sample record/ }));
    expect(props.onSample).toHaveBeenCalledTimes(1);
  });

  it("a chosen file goes to import", () => {
    const props = setup();
    const file = new File(["{}"], "run.json", { type: "application/json" });
    fireEvent.change(screen.getByTestId("import-input"), { target: { files: [file] } });
    expect(props.onImport).toHaveBeenCalledWith(file);
  });

  it("delete says so in a toast with Undo, and Undo brings it back", async () => {
    const restore = vi.fn(async () => undefined);
    const props = setup({ onDelete: vi.fn(async () => restore) });
    rowMenu("Rewrite it in Rust?", "Delete");
    expect(props.onDelete).toHaveBeenCalledWith("b");
    expect(await screen.findByText("Session deleted")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(restore).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Session restored")).toBeTruthy();
  });

  it("an Undo that fails says so instead of staying silent", async () => {
    const restore = vi.fn(async () => {
      throw new Error("quota");
    });
    setup({ onDelete: vi.fn(async () => restore) });
    rowMenu("Rewrite it in Rust?", "Delete");
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByText("The session could not be restored.")).toBeTruthy();
    expect(screen.queryByText("Session restored")).toBeNull();
  });

  it("a delete that cannot be undone offers no Undo", async () => {
    setup();
    rowMenu("Rewrite it in Rust?", "Delete");
    expect(await screen.findByText("Session deleted")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("an import problem is told inside the drawer and can be dismissed", () => {
    const props = setup({ error: "This file is not agent-council/session@1." });
    const alert = document.querySelector(".banner") as HTMLElement;
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toContain("not agent-council/session@1");
    fireEvent.click(within(alert).getByRole("button", { name: "Dismiss" }));
    expect(props.onDismissError).toHaveBeenCalledTimes(1);
  });

  it("closing it forgets the search", () => {
    const props = setup();
    const box = () => screen.getByRole("searchbox", { name: "Search questions" }) as HTMLInputElement;
    fireEvent.change(box(), { target: { value: "rust" } });
    expect(rows()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Close history" }));
    expect(props.onClose).toHaveBeenCalled();
    props.setOpen(false);
    props.setOpen(true);
    expect(box().value).toBe("");
    expect(rows()).toHaveLength(3);
  });
});

describe("HistoryDrawer: a stopped session", () => {
  it("is a failed row with a neutral Stopped chip; a plain failure keeps its own", () => {
    setup({ stopped: new Set(["b"]) });
    const [, failedRow] = rows();
    expect(failedRow!.textContent).toContain("Stopped");
    expect(failedRow!.textContent).not.toContain("Failed");
    expect(rows()[0]!.textContent).not.toContain("Stopped");
  });

  it("says it in Turkish", () => {
    setup({ stopped: new Set(["b"]) }, "tr");
    expect(rows()[1]!.textContent).toContain("Durduruldu");
  });
});

