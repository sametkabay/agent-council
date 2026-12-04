// AGE-157: the seat reader opens on a live session (while a seat writes and after it finishes), and the
// user can stop a run: a confirm that starts on "Keep going", a partial result and a "Stopped" History row.
// Gated first-round answers use `window.__zibbyStreamGate` in the kit mock.
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { seedPrefs, storedPrefs } from "./helpers.ts";
import { chooseReferee, chooseThreeSeats, mockCouncil, question, twoModels } from "./session.ts";

async function armStreamGate(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (window as unknown as {
      __zibbyStreamGate: { gate: number; calls: number; holdOthers: boolean; finishModel: string };
    }).__zibbyStreamGate = {
      gate: 0,
      calls: 0,
      holdOthers: true,
      // Seat 0 is Claude Haiku — it finishes; the other seats wait for Stop.
      finishModel: "claude-haiku-4-5-20251001",
    };
  });
}

const release = (page: Page, stage: number) =>
  page.evaluate((value) => {
    (window as unknown as { __zibbyStreamGate: { gate: number } }).__zibbyStreamGate.gate = value;
  }, stage);

// The run bar on a desktop, the status bar on a phone: not the confirm's own "Stop".
const stopButton = (page: Page, name: string) =>
  page
    .locator(".runbar, .statusbar")
    .getByRole("button", { name, exact: true })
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

// The copy the spec looks for, as the app shows it in each locale (the values of src/i18n*.ts).
const COPY = {
  en: {
    composer: /What do you want to ask the council\?/,
    start: /Start the council/,
    referee: /No referee/,
    stopButton: "Stop",
    stopTitle: "Stop the session?",
    stopBody: "Finished answers are saved.",
    keepGoing: "Keep going",
    stopConfirm: "Stop",
    stoppedTitle: "You stopped the session · 1/3 answers finished",
    answer: "Answer",
    writing: "Writing",
    closeReader: "Close the reader",
    newSession: "New session",
    history: "History",
    stopped: "Stopped",
  },
  tr: {
    composer: /Kurula ne sormak istersin\?/,
    start: /Kurulu başlat/,
    referee: /Hakem yok/,
    stopButton: "Durdur",
    stopTitle: "Oturum durdurulsun mu?",
    stopBody: "Tamamlanan cevaplar kaydedilir.",
    keepGoing: "Vazgeç",
    stopConfirm: "Durdur",
    stoppedTitle: "Oturumu durdurdun · 1/3 cevap tamamlandı",
    answer: "Cevap",
    writing: "Yazıyor",
    closeReader: "Okuyucuyu kapat",
    newSession: "Yeni oturum",
    history: "Geçmiş",
    stopped: "Durduruldu",
  },
} as const;

for (const locale of ["en", "tr"] as const) {
  const copy = COPY[locale];

  for (const theme of ["light", "dark"] as const) {
    test.describe(`AGE-157 · reader and stop, ${locale} ${theme} theme`, () => {
      test("read a seat while it writes and after it finishes, then stop: partial result and a Stopped row in History", async ({
        page,
      }, info) => {
        test.setTimeout(120_000);
        await page.emulateMedia({ colorScheme: theme });
        await twoModels(page);
        await mockCouncil(page);
        await armStreamGate(page);
        // The setup above runs in English; the session itself runs in the locale under test.
        if (locale === "tr") await seedPrefs(page, { ...(await storedPrefs(page)), locale: "tr" });

        await page.goto("/");
        const composer = page.getByRole("form", { name: copy.composer });
        await expect(composer).toBeVisible();
        await question(page).fill("Should the main street close at weekends?");
        await chooseThreeSeats(page);
        await chooseReferee(page, copy.referee);
        await page.getByRole("button", { name: copy.start }).click();

        const readButton = (n: number) =>
          page.locator(`.cs-seat[data-seat="${n}"] .idea-card__read`);
        const reader = page.getByTestId("seat-reader");

        // The top bar's "New session" waits while the run goes on.
        await expect(
          page.getByRole("button", { name: copy.newSession }).first(),
        ).toBeDisabled({ timeout: 20_000 });

        // While seat 1 writes: its text is partial, and the reader shows it and keeps growing.
        await release(page, 2);
        await expect(readButton(0)).toBeVisible({ timeout: 20_000 });
        await readButton(0).click();
        await expect(reader).toBeVisible();
        await expect(
          reader.getByRole("region", { name: copy.answer }),
        ).toContainText("Close the street on weekends");
        await expect(reader).toContainText(copy.writing);
        await release(page, 3);
        await expect(
          reader.getByRole("region", { name: copy.answer }),
        ).toContainText("and review it", { timeout: 20_000 });
        await expect(reader).toHaveCSS("opacity", "1");
        await page.screenshot({ path: info.outputPath(`${locale}-reader-writing.png`) });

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
          reader.getByRole("region", { name: copy.answer }),
        ).toContainText("after a season.");
        await page.keyboard.press("ArrowRight");
        await expect(reader).toHaveAttribute("data-seat", "1");
        await page.keyboard.press("Escape");
        await expect(reader).toHaveCount(0);

        // The open reader is axe-clean (axe runs in a page of its own, so it is closed with its button).
        await readButton(2).click();
        await expect(reader).toBeVisible();
        expect(await serious(page), "the open reader").toEqual([]);
        await page.getByRole("button", { name: copy.closeReader }).click();
        await expect(reader).toHaveCount(0);

        // Stop: the confirm starts on "Keep going"; keeping going changes nothing, stopping ends the run.
        await stopButton(page, copy.stopButton).click();
        const confirm = page
          .locator("dialog[open]")
          .filter({ hasText: copy.stopTitle });
        await expect(confirm).toContainText(copy.stopBody);
        await expect(
          confirm.getByRole("button", { name: copy.keepGoing }),
        ).toBeFocused();
        await expect(confirm).toHaveCSS("opacity", "1");
        await page.screenshot({ path: info.outputPath(`${locale}-stop-confirm.png`) });
        await confirm.getByRole("button", { name: copy.keepGoing }).click();
        await expect(confirm).toHaveCount(0);
        await expect(stopButton(page, copy.stopButton)).toBeVisible();
        await stopButton(page, copy.stopButton).click();
        await confirm.getByRole("button", { name: copy.stopConfirm, exact: true }).click();

        // A partial result, with a neutral banner and the count; nothing is said about a failure.
        await expect(page.locator(".result")).toBeVisible({ timeout: 30_000 });
        await expect(page.getByText(copy.stoppedTitle)).toBeVisible();
        await expect(page.locator(".result .banner--danger")).toHaveCount(0);
        expect(await serious(page), "the stopped result").toEqual([]);
        await page.screenshot({ path: info.outputPath(`${locale}-stopped-result.png`) });

        // History keeps it as a stopped session.
        await page.getByRole("button", { name: copy.history, exact: true }).click();
        const row = page.locator("dialog.hd[open] li.hd__row").first();
        await expect(row).toContainText(
          "Should the main street close at weekends?",
        );
        await expect(row).toContainText(copy.stopped);
        await expect(page.locator("dialog.hd[open]")).toHaveCSS("opacity", "1");
        await page.screenshot({ path: info.outputPath(`${locale}-history-stopped.png`) });
      });
    });
  }
}
