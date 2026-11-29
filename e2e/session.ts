// Shared steps for the specs that need a finished session: the composer, a mocked provider, the result screen.
import type { Locator, Page } from "@playwright/test";
import { expect } from "./fixtures.ts";
import { addModel, FAKE_KEY, mockProvider } from "./helpers.ts";

export const form = (page: Page) => page.getByRole("form", { name: "What do you want to ask the council?" });
export const question = (page: Page) => page.locator("#setup-question");
export const startButton = (page: Page) => page.getByRole("button", { name: /Start the council/ });
export const seat = (page: Page, n: number) => page.locator(`#seat-chip-${n}`);

/** A floating list closes when the page scrolls behind it, so the trigger is brought into view before it is pressed. */
export async function open(trigger: Locator) {
  await trigger.evaluate(
    (element) =>
      new Promise<void>((resolve) => {
        element.scrollIntoView({ block: "center", behavior: "instant" });
        // The scroll event is delivered with the next frame; let it pass before the press.
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  // The list is open when the trigger says so. A press that did not open it is repeated until the
  // list is open or the time is up, instead of waiting for an option that never comes (AGE-94).
  await expect(async () => {
    if ((await trigger.getAttribute("aria-expanded")) !== "true") await trigger.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "true", { timeout: 2_000 });
  }).toPass({ timeout: 10_000 });
}

/**
 * Picks an option of the list that is open. The click is dispatched on the option: Playwright's own
 * scroll-into-view moves the page behind a fixed panel in WebKit, which closes the panel.
 */
export async function pickOption(page: Page, name: string | RegExp) {
  await page.getByRole("option", { name }).dispatchEvent("click");
}

export async function chooseSeat(page: Page, n: number, label: string | RegExp) {
  await open(seat(page, n));
  await pickOption(page, label);
}

export async function chooseReferee(page: Page, name: string | RegExp) {
  await open(page.locator("#setup-referee"));
  await pickOption(page, name);
}

/** Two models in the library, then a fresh tab: the composer is the home screen, the keys are gone. */
export async function twoModels(page: Page) {
  await addModel(page, "OpenAI", "gpt-x");
  await addModel(page, "Anthropic", "claude-y");
  await page.evaluate(() => sessionStorage.clear());
}

/**
 * An OpenAI-compatible stand-in that plays every council phase from the prompt alone: every score
 * is 8 and every critique is accepted, so a run is deterministic. Nothing leaves the browser.
 */
export async function mockCouncil(page: Page): Promise<void> {
  let answers = 0;
  const reply = (text: string) => ({ json: { choices: [{ message: { role: "assistant", content: text } }] } });
  await mockProvider(page, "https://api.openai.com/**", ({ body }) => {
    const parsed = JSON.parse(body ?? "{}") as { messages?: Array<{ role: string; content: string }> };
    const user = parsed.messages?.find((message) => message.role === "user")?.content ?? "";
    if (user.includes("Score every other answer")) {
      const labels = [...user.matchAll(/^Label (\w+):/gm)].map((match) => match[1]);
      return reply("```json\n" + JSON.stringify(labels.map((label) => ({ targetLabel: label, score: 8, issue: "fine" }))) + "\n```");
    }
    if (user.includes("Critiques:")) {
      const labels = [...user.matchAll(/^- (\w+) score \d+:/gm)].map((match) => match[1]);
      const decisions = labels.map((label) => ({ targetLabel: label, verdict: "accept", reason: "ok" }));
      const previous = user.split("Your previous answer:\n")[1]?.split("\nCritiques:")[0] ?? "";
      return reply(`DECISIONS\n${JSON.stringify(decisions)}\nANSWER\n${previous}`);
    }
    answers += 1;
    return reply(`Answer ${answers}: close the street on weekends, and review it after a season.`);
  });
}

/** Runs one whole session (three seats, no referee) through the composer and waits for the result screen. */
export async function runCouncil(page: Page, ask: string): Promise<void> {
  await page.goto("/");
  await expect(form(page)).toBeVisible();
  await question(page).fill(ask);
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
  await expect(page.getByRole("list", { name: "Progress of the council" })).toBeVisible();
  await page.getByRole("button", { name: "Skip animation" }).click({ timeout: 5_000 }).catch(() => undefined);
  await expect(page.locator(".result")).toBeVisible({ timeout: 60_000 });
}

/** A replay control by name. On a phone the less used ones (To start, To end, Speed, Export) sit behind the "⋯" menu. */
export async function pressReplay(page: Page, name: string | RegExp): Promise<void> {
  const button = page.getByRole("button", { name }).filter({ visible: true }).first();
  if ((await button.count()) === 0) await page.locator(".rp-menu summary").click();
  await page.getByRole("button", { name }).filter({ visible: true }).first().click();
}

/** A replay opens on the Hall tab on a phone; the call list is on the Inspector tab. */
export async function showInspectorTab(page: Page): Promise<void> {
  if ((page.viewportSize()?.width ?? 1280) >= 768) return;
  await page.getByRole("tab", { name: "Inspector" }).click();
}
