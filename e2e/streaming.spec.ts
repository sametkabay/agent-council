// AGE-72: a reply streams into the seat's card, and the model's thought streams apart from it.
// The provider is a fetch stand-in inside the page, so the test decides when each piece arrives:
// nothing here waits on a timer to prove growth. No request leaves the preview.
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { addModel, FAKE_KEY } from "./helpers.ts";
import { chooseReferee, chooseSeat, form, mockCouncil, pressReplay, showInspectorTab, question, startButton } from "./session.ts";

declare global {
  interface Window {
    __gate: number;
  }
}

/**
 * First-round answers of `api.openai.com` stream in three stages that the test releases with
 * `window.__gate`: the thought, the start of the reply, more of it, the end. Every other call is answered by
 * `mockCouncil` in one piece.
 */
async function streamFirstAnswers(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__gate = 0;
    const real = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const body = typeof init?.body === "string" ? init.body : "";
      if (!url.startsWith("https://api.openai.com/") || !body.includes('"stream":true') || !body.includes("Write your own answer")) {
        return real(input, init);
      }
      const encoder = new TextEncoder();
      const event = (delta: Record<string, unknown>, finish: string | null = null) =>
        encoder.encode(`data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
      const stages = [
        [event({ reasoning_content: "Weighing " }), event({ reasoning_content: "both sides. " })],
        [event({ content: "Close the street " }), event({ content: "on weekends " })],
        [event({ content: "and review " }), event({ content: "it " })],
        [event({ content: "after a season." }, "stop"), encoder.encode("data: [DONE]\n\n")],
      ];
      let stage = 0;
      let index = 0;
      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          while (stage < stages.length && window.__gate <= stage) await new Promise((resolve) => setTimeout(resolve, 15));
          const chunks = stages[stage];
          if (!chunks) return controller.close();
          controller.enqueue(chunks[index] as Uint8Array);
          index += 1;
          if (index === chunks.length) {
            stage += 1;
            index = 0;
          }
        },
      });
      return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
    };
  });
}

const release = (page: Page, stage: number) => page.evaluate((value) => (window.__gate = value), stage);

test.describe("AGE-72 · streaming reply and thought", () => {
  test("the card's text grows piece by piece, the thought streams apart and folds, the record keeps both", async ({ page, isMobile }) => {
    test.setTimeout(120_000);
    await mockCouncil(page);
    await streamFirstAnswers(page);
    await addModel(page, "OpenAI", "gpt-x");
    await page.evaluate(() => sessionStorage.clear());

    await page.goto("/");
    await expect(form(page)).toBeVisible();
    await question(page).fill("Should the main street close at weekends?");
    for (const n of [0, 1, 2]) await chooseSeat(page, n, /gpt-x/);
    await chooseReferee(page, /No referee/);
    await startButton(page).click();
    const needsKey = page.locator(".error-summary").getByRole("button", { name: "Enter the key" });
    if (await needsKey.isVisible().catch(() => false)) {
      await needsKey.click();
      const dialog = page.locator("dialog[open]").filter({ hasText: "Enter the API key" });
      await dialog.getByLabel("API key", { exact: true }).fill(FAKE_KEY);
      await dialog.getByRole("button", { name: "Save and start" }).click();
    }

    const seatCard = (n: number) => page.locator(`.cs-seat[data-seat="${n}"] .idea-card`);
    const seatChip = (n: number) => page.locator(`.cs-seat[data-seat="${n}"] .status-chip`);
    // Nothing has streamed yet: the card is waiting, with no text and no thought.
    await expect(seatCard(0)).toBeVisible({ timeout: 20_000 });
    await expect(seatCard(0).locator(".live-text")).toHaveCount(0);
    await expect(seatCard(0).locator(".live-think")).toHaveCount(0);

    // The thought arrives first. It is offered, folded, and the reply stays empty.
    await release(page, 1);
    const toggle = seatCard(0).getByRole("button", { name: "Thinking", exact: true });
    await expect(toggle).toBeVisible({ timeout: 20_000 });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(seatCard(0).locator(".live-text")).toHaveCount(0);
    if (!isMobile) {
      // The inspector is closed until it is asked for; then it follows the running call: the thought grows in its own section.
      await page.getByRole("button", { name: "Inspector", exact: true }).click();
      const live = page.getByRole("region", { name: "Live call" }).first();
      await expect(live).toBeVisible();
      await expect(live.getByRole("region", { name: "Thinking" })).toContainText("Weighing both sides.");
      await expect(live.getByText("Waiting for the first token")).toBeVisible();
    }
    await toggle.click();
    await expect(seatCard(0).locator(".live-text--thought")).toContainText("Weighing both sides.");
    await toggle.click();

    // The first part of the reply: the card shows it, and only it.
    await release(page, 2);
    const text = seatCard(0).locator(".live-text");
    await expect(text).toHaveText("Close the street on weekends", { timeout: 20_000 });
    const partial = (await text.textContent()) ?? "";
    await expect(text).toHaveAttribute("data-live", "true");
    await expect(seatChip(0)).toHaveAttribute("data-status", "writing");
    if (!isMobile) {
      const live = page.getByRole("region", { name: "Live call" }).first();
      await expect(live.getByRole("region", { name: "Reply so far" })).toContainText("Close the street on weekends");
    }

    // More of the reply: the same text got longer while the call is still running.
    await release(page, 3);
    await expect(text).toHaveText("Close the street on weekends and review it", { timeout: 20_000 });
    expect(((await text.textContent()) ?? "").length).toBeGreaterThan(partial.length);
    await expect(seatChip(0)).toHaveAttribute("data-status", "writing");

    // The end of the stream: the session goes on to its result.
    await release(page, 4);

    await page.getByRole("button", { name: "Skip animation" }).click({ timeout: 5_000 }).catch(() => undefined);
    await expect(page.locator(".result")).toBeVisible({ timeout: 90_000 });

    // The process view of the finished session: the thought is on the call, apart from the answer.
    await page.getByRole("button", { name: "Inspect the process" }).click();
    await expect(page.getByRole("tab", { name: "Inspector" })).toBeVisible();
    await pressReplay(page, "To end");
    await showInspectorTab(page);
    await page.getByRole("option", { name: /Answer/ }).first().click();
    await page.getByRole("tab", { name: "Stream" }).click();
    const thought = page.locator("details.ins-thought").first();
    await thought.locator("summary").click();
    await expect(thought).toContainText("Weighing both sides.");
    await expect(page.locator(".ins-pre").filter({ hasText: "after a season." }).first()).toBeVisible();
  });
});
