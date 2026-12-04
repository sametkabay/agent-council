// Testing Library's default wait is 1s. On a busy CI runner that is often too short.
import { configure } from "@testing-library/dom";
import { vi } from "vitest";

if (process.env.CI) {
  configure({ asyncUtilTimeout: 5_000 });
}

vi.mock("@zibby-run/app-kit/react", () => ({
  useCreditBalance: () => null,
}));

vi.mock("@zibby-run/app-kit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@zibby-run/app-kit")>();
  return {
    ...actual,
    streamZibbyAi: vi.fn(async (_req: unknown, opts?: { onDelta?: (chunk: string) => void }) => {
      opts?.onDelta?.("Mock council answer.");
      return {
        text: "Mock council answer.",
        model: null,
        stopReason: "end_turn",
        images: [],
        terminal: { charged_cr: 1, balance_cr: 100 },
        requestId: null,
      };
    }),
    installHostBridge: () => () => undefined,
    publishBalance: () => undefined,
    hostNavigate: () => undefined,
    isEmbedded: () => false,
    setMockLoader: () => undefined,
  };
});
