// AGE-198: a model id in a seat header is never cut off silently. Its end is as wide as its text, with the longest status chip beside it.
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { addModel, FAKE_KEY, mockProvider } from "./helpers.ts";
import { chooseReferee, chooseSeat, form, question, startButton } from "./session.ts";

const MODELS = ["evren/gemma-4-31b", "evren/qwen3.8-flash-next", "evren/deepseek-v4.1-flash"];
const SLOW_MODEL = MODELS[2]!;
const SLOW_MS = 4000;
/** The longest chip a seat shows beside its name while it is done. */
const LONGEST_CHIP = "Done · 12.9 s";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The first two seats answer at once; the third holds the session on the stage while they are measured. */
async function mockHeldCouncil(page: Page): Promise<void> {
  const reply = (text: string) => ({ json: { choices: [{ message: { role: "assistant", content: text } }] } });
  await mockProvider(page, "https://api.openai.com/**", async ({ body }) => {
    const parsed = JSON.parse(body ?? "{}") as { model?: string };
    if (parsed.model === SLOW_MODEL) await wait(SLOW_MS);
    return reply("Close the street on weekends, and review it after a season.");
  });
}

async function startLongNamedSession(page: Page): Promise<void> {
  await mockHeldCouncil(page);
  for (const model of MODELS) await addModel(page, "OpenAI", model);
  await page.evaluate(() => sessionStorage.clear());
  await page.goto("/");
  await expect(form(page)).toBeVisible();
  await question(page).fill("Should the main street close at weekends?");
  for (const [n, model] of MODELS.entries()) await chooseSeat(page, n, new RegExp(model.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  await chooseReferee(page, /No referee/);
  await startButton(page).click();
  const needsKey = page.locator(".error-summary").getByRole("button", { name: "Enter the key" });
  if (await needsKey.isVisible().catch(() => false)) {
    await needsKey.click();
    const dialog = page.locator("dialog[open]").filter({ hasText: "Enter the API key" });
    await dialog.getByLabel("API key", { exact: true }).fill(FAKE_KEY);
    await dialog.getByRole("button", { name: "Save and start" }).click();
  }
  await expect(page.locator('.cs-seat[data-seat="0"]')).toHaveAttribute("data-status", "done", { timeout: 20_000 });
}

/** Every model name on the stage fits its own box, and the box is inside its seat header. */
async function expectModelsFit(page: Page): Promise<void> {
  const models: Locator = page.locator(".seat-unit__model");
  await expect(models).toHaveCount(MODELS.length);
  // The longest chip is put in place of the real one, so the narrowest header is measured whatever the mock's timing was.
  await page.evaluate((chip) => {
    for (const label of Array.from(document.querySelectorAll(".seat-unit__status .status-chip__text"))) label.textContent = chip;
  }, LONGEST_CHIP);
  const rows = await models.evaluateAll((elements) =>
    elements.map((element) => {
      const model = element as HTMLElement;
      const who = model.parentElement as HTMLElement;
      const head = who.parentElement as HTMLElement;
      return {
        title: model.title,
        text: model.textContent ?? "",
        scrollWidth: model.scrollWidth,
        clientWidth: model.clientWidth,
        right: model.getBoundingClientRect().right,
        whoRight: who.getBoundingClientRect().right,
        headRight: head.getBoundingClientRect().right,
        statusLeft: (head.querySelector(".seat-unit__status") as HTMLElement).getBoundingClientRect().left,
      };
    }),
  );
  for (const row of rows) {
    expect(row.scrollWidth, `${row.title}: "${row.text}" is cut off`).toBeLessThanOrEqual(row.clientWidth);
    expect(row.right, `${row.title} runs into the status chip`).toBeLessThanOrEqual(row.statusLeft + 0.5);
    expect(row.right, `${row.title} leaves its header`).toBeLessThanOrEqual(row.headRight + 0.5);
  }
}

test.describe("AGE-198 · model names in the seat header", () => {
  test("desktop 1440×900, with the inspector open and without", async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await startLongNamedSession(page);
    await expectModelsFit(page);
    await page.getByRole("button", { name: "Inspector" }).first().click();
    await expectModelsFit(page);
  });

  test("phone 390×844", async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await startLongNamedSession(page);
    await expectModelsFit(page);
  });
});
