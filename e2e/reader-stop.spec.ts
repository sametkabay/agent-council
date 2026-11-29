// AGE-157: the seat reader opens on a live session (while a seat writes and after it finishes), and the
// user can stop a run: a confirm that starts on "Keep going", a partial result and a "Stopped" History row.
// The provider is a fetch stand-in inside the page: the test releases each piece. No request leaves the preview.
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { addModel, FAKE_KEY } from "./helpers.ts";
import {
  chooseReferee,
  chooseSeat,
  form,
  mockCouncil,
  question,
  startButton,
} from "./session.ts";

declare global {
  interface Window {
    __gate: number;
    __calls: number;
  }
}

/**
 * First-round answers of `api.openai.com` stream in stages released by `window.__gate`. The first call
 * (seat 1) may run to its end at gate 4; the others stop after stage 3 and wait until the request is aborted,
 * which is what a stop does. Every other call is answered by `mockCouncil` in one piece.
 */
async function streamUntilStopped(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__gate = 0;
    window.__calls = 0;
    const real = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      const body = typeof init?.body === "string" ? init.body : "";
      if (
        !url.startsWith("https://api.openai.com/") ||
        !body.includes('"stream":true') ||
        !body.includes("Write your own answer")
      ) {
        return real(input, init);
      }
      const id = window.__calls;
      window.__calls += 1;
      const signal = init?.signal ?? undefined;
      const encoder = new TextEncoder();
      const event = (
        delta: Record<string, unknown>,
        finish: string | null = null,
      ) =>
        encoder.encode(
          `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`,
        );
      const stages = [
        [event({ reasoning_content: "Weighing both sides. " })],
        [
          event({ content: "Close the street " }),
          event({ content: "on weekends " }),
        ],
        [event({ content: "and review it " })],
        [
          event({ content: "after a season." }, "stop"),
          encoder.encode("data: [DONE]\n\n"),
        ],
      ];
      const last = id === 0 ? stages.length : stages.length - 1;
      let stage = 0;
      let index = 0;
      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          while (stage < last && window.__gate <= stage) {
            if (signal?.aborted)
              return controller.error(
                new DOMException("Aborted", "AbortError"),
              );
            await new Promise((resolve) => setTimeout(resolve, 15));
          }
          if (stage >= last) {
            // Nothing more is coming for this call: wait for the stop.
            if (stage >= stages.length) return controller.close();
            await new Promise<void>((resolve) => {
              if (signal?.aborted) return resolve();
              signal?.addEventListener("abort", () => resolve(), {
                once: true,
              });
            });
            return controller.error(new DOMException("Aborted", "AbortError"));
          }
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
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    };
  });
}

const release = (page: Page, stage: number) =>
  page.evaluate((value) => (window.__gate = value), stage);
// The run bar on a desktop, the status bar on a phone: not the confirm's own "Stop".
const stopButton = (page: Page) =>
  page
    .locator(".runbar, .statusbar")
    .getByRole("button", { name: "Stop", exact: true })
    .filter({ visible: true });

/** Serious and critical axe findings on the screen as it is now (the open reader is a modal, so it alone is scanned then). */
async function serious(page: Page): Promise<string[]> {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished),
    ),
  );
  await page.waitForTimeout(600);
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  // Axe runs in a page of its own: this one must have the focus back before the keyboard is used again.
  await page.bringToFront();
  return result.violations
    .filter(
      (violation) =>
        violation.impact === "serious" || violation.impact === "critical",
    )
    .map(
      (violation) =>
        `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join("; ")}`,
    );
}

for (const theme of ["light", "dark"] as const) {
  test.describe(`AGE-157 · reader and stop, ${theme} theme`, () => {
    test("read a seat while it writes and after it finishes, then stop: partial result and a Stopped row in History", async ({
      page,
    }, info) => {
      test.setTimeout(120_000);
      await page.emulateMedia({ colorScheme: theme });
      await mockCouncil(page);
      await streamUntilStopped(page);
      await addModel(page, "OpenAI", "gpt-x");
      await page.evaluate(() => sessionStorage.clear());

      await page.goto("/");
      await expect(form(page)).toBeVisible();
      await question(page).fill("Should the main street close at weekends?");
      for (const n of [0, 1, 2]) await chooseSeat(page, n, /gpt-x/);
      await chooseReferee(page, /No referee/);
      await startButton(page).click();
      const needsKey = page
        .locator(".error-summary")
        .getByRole("button", { name: "Enter the key" });
      if (await needsKey.isVisible().catch(() => false)) {
        await needsKey.click();
        const dialog = page
          .locator("dialog[open]")
          .filter({ hasText: "Enter the API key" });
        await dialog.getByLabel("API key", { exact: true }).fill(FAKE_KEY);
        await dialog.getByRole("button", { name: "Save and start" }).click();
      }

      const readButton = (n: number) =>
        page.locator(`.cs-seat[data-seat="${n}"] .idea-card__read`);
      const reader = page.getByTestId("seat-reader");

      // The top bar's "New session" waits while the run goes on.
      await expect(
        page.getByRole("button", { name: /New session/ }).first(),
      ).toBeDisabled({ timeout: 20_000 });

      // While seat 1 writes: its text is partial, and the reader shows it and keeps growing.
      await release(page, 2);
      await expect(readButton(0)).toBeVisible({ timeout: 20_000 });
      await readButton(0).click();
      await expect(reader).toBeVisible();
      await expect(
        reader.getByRole("region", { name: "Answer" }),
      ).toContainText("Close the street on weekends");
      await expect(reader).toContainText("Writing");
      await release(page, 3);
      await expect(
        reader.getByRole("region", { name: "Answer" }),
      ).toContainText("and review it", { timeout: 20_000 });
      await expect(reader).toHaveCSS("opacity", "1");
      await page.screenshot({ path: info.outputPath("reader-writing.png") });

      // Esc closes it and the focus is back on the card's button.
      await page.keyboard.press("Escape");
      await expect(reader).toHaveCount(0);
      await expect(readButton(0)).toBeFocused();

      // After seat 1 finishes, the reader shows the whole text; → goes to the next seat.
      await release(page, 4);
      await expect(
        page.locator('.cs-seat[data-seat="0"] .status-chip'),
      ).toHaveAttribute("data-status", "done", { timeout: 20_000 });
      await readButton(0).click();
      await expect(
        reader.getByRole("region", { name: "Answer" }),
      ).toContainText("after a season.");
      await page.keyboard.press("ArrowRight");
      await expect(reader).toHaveAttribute("data-seat", "1");
      await page.keyboard.press("Escape");
      await expect(reader).toHaveCount(0);

      // The open reader is axe-clean (axe runs in a page of its own, so it is closed with its button).
      await readButton(2).click();
      await expect(reader).toBeVisible();
      expect(await serious(page), "the open reader").toEqual([]);
      await page.getByRole("button", { name: "Close the reader" }).click();
      await expect(reader).toHaveCount(0);

      // Stop: the confirm starts on "Keep going"; keeping going changes nothing, stopping ends the run.
      await stopButton(page).click();
      const confirm = page
        .locator("dialog[open]")
        .filter({ hasText: "Stop the session?" });
      await expect(confirm).toContainText("Finished answers are saved.");
      await expect(
        confirm.getByRole("button", { name: "Keep going" }),
      ).toBeFocused();
      await expect(confirm).toHaveCSS("opacity", "1");
      await page.screenshot({ path: info.outputPath("stop-confirm.png") });
      await confirm.getByRole("button", { name: "Keep going" }).click();
      await expect(confirm).toHaveCount(0);
      await expect(stopButton(page)).toBeVisible();
      await stopButton(page).click();
      await confirm.getByRole("button", { name: "Stop", exact: true }).click();

      // A partial result, with a neutral banner and the count; nothing is said about a failure.
      await expect(page.locator(".result")).toBeVisible({ timeout: 30_000 });
      await expect(
        page.getByText("You stopped the session · 1/3 answers finished"),
      ).toBeVisible();
      await expect(page.locator(".result .banner--danger")).toHaveCount(0);
      expect(await serious(page), "the stopped result").toEqual([]);
      await page.screenshot({ path: info.outputPath("stopped-result.png") });

      // History keeps it as a stopped session.
      await page.getByRole("button", { name: "History", exact: true }).click();
      const row = page.locator("dialog.hd[open] li.hd__row").first();
      await expect(row).toContainText(
        "Should the main street close at weekends?",
      );
      await expect(row).toContainText("Stopped");
      await expect(page.locator("dialog.hd[open]")).toHaveCSS("opacity", "1");
      await page.screenshot({ path: info.outputPath("history-stopped.png") });
    });
  });
}
