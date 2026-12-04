import { createMockStream } from "@zibby-run/app-kit/mock";

/** Local-dev canned answers when the app is not embedded in the Zibby shell. */
export const mockStreamZibbyAi = createMockStream({
  cannedAnswer: (req) => {
    const action = req.action ?? "";
    if (action === "council_critique") {
      return '[{"targetLabel":"B","score":7,"issue":"Could be more specific."}]';
    }
    if (action === "council_revise") {
      return [
        "DECISIONS",
        '[{"targetLabel":"B","verdict":"partial","reason":"Fair point."}]',
        "ANSWER",
        "Mock revised answer from Zibby. Nothing left the browser.",
      ].join("\n");
    }
    if (action === "council_referee") {
      return "Mock short summary.";
    }
    return "Mock reply from Zibby. Nothing left the browser.";
  },
  quoteFor: () => 2,
});
