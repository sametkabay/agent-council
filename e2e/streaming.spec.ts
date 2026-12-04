// AGE-72: a reply streams into the seat's card. On the Zibby line the kit mock has no
// separate reasoning channel; gated text growth is driven by `window.__zibbyStreamGate`.
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { chooseReferee, chooseThreeSeats, form, mockCouncil, pressReplay, showInspectorTab, question, startButton, twoModels } from "./session.ts";

async function armStreamGate(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (window as unknown as { __zibbyStreamGate: { gate: number; calls: number } }).__zibbyStreamGate = {
      gate: 0,
      calls: 0,
    };
  });
}

const release = (page: Page, stage: number) =>
  page.evaluate((value) => {
    (window as unknown as { __zibbyStreamGate: { gate: number } }).__zibbyStreamGate.gate = value;
  }, stage);

test.describe("AGE-72 · streaming reply", () => {
  test("the card's text grows piece by piece and the record keeps the reply", async ({ page, isMobile }) => {
    test.setTimeout(120_000);
    await twoModels(page);
    await mockCouncil(page);
    await armStreamGate(page);

    await page.goto("/");
    await expect(form(page)).toBeVisible();
    await question(page).fill("Should the main street close at weekends?");
    await chooseThreeSeats(page);
    await chooseReferee(page, /No referee/);
    await startButton(page).click();

    const seatCard = (n: number) => page.locator(`.cs-seat[data-seat="${n}"] .idea-card`);
    const seatChip = (n: number) => page.locator(`.cs-seat[data-seat="${n}"] .status-chip`);
    await expect(seatCard(0)).toBeVisible({ timeout: 20_000 });
    await expect(seatCard(0).locator(".live-text")).toHaveCount(0);

    // First pieces of the reply.
    await release(page, 2);
    const text = seatCard(0).locator(".live-text");
    await expect(text).toHaveText("Close the street on weekends", { timeout: 20_000 });
    const partial = (await text.textContent()) ?? "";
    await expect(text).toHaveAttribute("data-live", "true");
    await expect(seatChip(0)).toHaveAttribute("data-status", "writing");
    if (!isMobile) {
      await page.getByRole("button", { name: "Inspector", exact: true }).click();
      const live = page.getByRole("region", { name: "Live call" }).first();
      await expect(live).toBeVisible();
      await expect(live.getByRole("region", { name: "Reply so far" })).toContainText("Close the street on weekends");
    }

    // More of the reply.
    await release(page, 3);
    await expect(text).toHaveText("Close the street on weekends and review it", { timeout: 20_000 });
    expect(((await text.textContent()) ?? "").length).toBeGreaterThan(partial.length);
    await expect(seatChip(0)).toHaveAttribute("data-status", "writing");

    // Finish the stream.
    await release(page, 4);
    await page.getByRole("button", { name: "Skip animation" }).click({ timeout: 5_000 }).catch(() => undefined);
    await expect(page.locator(".result")).toBeVisible({ timeout: 90_000 });

    await page.getByRole("button", { name: "Inspect the process" }).click();
    await expect(page.getByRole("tab", { name: "Inspector" })).toBeVisible();
    await pressReplay(page, "To end");
    await showInspectorTab(page);
    await page.getByRole("option", { name: /Answer/ }).first().click();
    await page.getByRole("tab", { name: "Stream" }).click();
    await expect(page.locator(".ins-pre").filter({ hasText: "after a season." }).first()).toBeVisible();
  });
});
