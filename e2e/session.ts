// Shared steps for the specs that need a finished session: the composer, Zibby mock, the result screen.
import type { Locator, Page } from "@playwright/test";
import { expect } from "./fixtures.ts";
import { addModel } from "./helpers.ts";

export const form = (page: Page) => page.getByRole("form", { name: "What do you want to ask the council?" });
export const question = (page: Page) => page.locator("#setup-question");
export const startButton = (page: Page) => page.getByRole("button", { name: /Start the council/ });
export const seat = (page: Page, n: number) => page.locator(`#seat-chip-${n}`);

/** Distinct catalog labels for three seats — never `|` across two visible options (strict mode). */
export const SEAT_MODELS = [/Claude Haiku/, /Claude Sonnet/, /GPT-5/] as const;

/** A floating list closes when the page scrolls behind it, so the trigger is brought into view before it is pressed. */
export async function open(trigger: Locator) {
  await trigger.evaluate(
    (element) =>
      new Promise<void>((resolve) => {
        element.scrollIntoView({ block: "center", behavior: "instant" });
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  await expect(async () => {
    if ((await trigger.getAttribute("aria-expanded")) !== "true") await trigger.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "true", { timeout: 2_000 });
  }).toPass({ timeout: 10_000 });
}

/**
 * Picks an option of the list that is open. The click is dispatched on the option: Playwright's own
 * scroll-into-view moves the page behind a fixed panel in WebKit, which closes the panel.
 * Long library labels are shortened in the option text; the full string stays in `title`.
 */
export async function pickOption(page: Page, name: string | RegExp) {
  const byRole = page.getByRole("option", { name });
  const count = await byRole.count();
  if (count === 1) {
    await byRole.dispatchEvent("click");
    return;
  }
  if (count > 1) {
    throw new Error(`pickOption: ${count} options match ${String(name)}`);
  }
  const titles = page.locator("li[role='option'] .seat-option__name[title]");
  const n = await titles.count();
  for (let i = 0; i < n; i++) {
    const title = (await titles.nth(i).getAttribute("title")) ?? "";
    const hit = typeof name === "string" ? title === name : name.test(title);
    if (!hit) continue;
    await titles.nth(i).locator("xpath=ancestor::li[@role='option']").dispatchEvent("click");
    return;
  }
  await byRole.dispatchEvent("click");
}

export async function chooseSeat(page: Page, n: number, label: string | RegExp) {
  await open(seat(page, n));
  await pickOption(page, label);
}

export async function chooseThreeSeats(page: Page) {
  for (const [n, label] of SEAT_MODELS.entries()) await chooseSeat(page, n, label);
}

export async function chooseReferee(page: Page, name: string | RegExp) {
  await open(page.locator("#setup-referee"));
  await pickOption(page, name);
}

/** Catalog already seeds models; ensure GPT-5 and Claude Haiku labels exist for seat picks. */
export async function twoModels(page: Page) {
  await addModel(page, "OpenAI", "GPT-5");
  await addModel(page, "Anthropic", "Claude Haiku");
  await page.goto("/");
}

/** Zibby e2e uses `window.__zibbyAiMock` (see fixtures); no HTTP provider stand-in. */
export async function mockCouncil(_page: Page): Promise<void> {
  // no-op: the kit mock in src/zibbyMock.ts answers council phases.
}

/** Runs one whole session (three seats, no referee) through the composer and waits for the result screen. */
export async function runCouncil(page: Page, ask: string): Promise<void> {
  await page.goto("/");
  await expect(form(page)).toBeVisible();
  await question(page).fill(ask);
  await chooseThreeSeats(page);
  await chooseReferee(page, /No referee/);
  await startButton(page).click();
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
