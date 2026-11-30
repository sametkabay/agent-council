// AGE-198: a model id in a seat header is never cut off silently. Its end is as wide as its text, with the longest status chip beside it.
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { addModel, FAKE_KEY, mockProvider, seedPrefs, storedPrefs } from "./helpers.ts";
import { chooseReferee, chooseSeat, question } from "./session.ts";

const MODELS = ["evren/gemma-4-31b", "evren/qwen3.8-flash-next", "evren/deepseek-v4.1-flash"];
const SLOW_MODEL = MODELS[2]!;
const SLOW_MS = 4000;
/** The longest chip a seat shows beside its name while it is done. */
const LONGEST_CHIP = "Done · 12.9 s";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The first two seats answer at once; the third holds the session on the stage while they are measured. */
async function mockHeldCouncil(page: Page, slowMs = SLOW_MS): Promise<void> {
  const reply = (text: string) => ({ json: { choices: [{ message: { role: "assistant", content: text } }] } });
  await mockProvider(page, "https://api.openai.com/**", async ({ body }) => {
    const parsed = JSON.parse(body ?? "{}") as { model?: string };
    if (parsed.model === SLOW_MODEL) await wait(slowMs);
    return reply("Close the street on weekends, and review it after a season.");
  });
}

/** The words of each locale this spec presses; the values of src/i18n*.ts. */
const COPY = {
  en: { start: /Start the council/, referee: /No referee/, enterKey: "Enter the key", keyTitle: "Enter the API key", keyField: "API key", saveStart: "Save and start", longChip: /Still thinking · \d+ s/ },
  tr: { start: /Kurulu başlat/, referee: /Hakem yok/, enterKey: "Anahtarı gir", keyTitle: "API anahtarını gir", keyField: "API anahtarı", saveStart: "Kaydet ve başlat", longChip: /Uzun düşünüyor · \d+ sn/ },
} as const;

async function startLongNamedSession(page: Page, locale: "en" | "tr" = "en", slowMs = SLOW_MS): Promise<void> {
  const copy = COPY[locale];
  await mockHeldCouncil(page, slowMs);
  for (const model of MODELS) await addModel(page, "OpenAI", model);
  await page.evaluate(() => sessionStorage.clear());
  // The library is filled in English; the session runs in the locale under test.
  if (locale === "tr") await seedPrefs(page, { ...(await storedPrefs(page)), locale: "tr" });
  await page.goto("/");
  await expect(page.locator("#setup-question")).toBeVisible();
  await question(page).fill("Should the main street close at weekends?");
  for (const [n, model] of MODELS.entries()) await chooseSeat(page, n, new RegExp(model.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  await chooseReferee(page, copy.referee);
  await page.getByRole("button", { name: copy.start }).click();
  const needsKey = page.locator(".error-summary").getByRole("button", { name: copy.enterKey });
  if (await needsKey.isVisible().catch(() => false)) {
    await needsKey.click();
    const dialog = page.locator("dialog[open]").filter({ hasText: copy.keyTitle });
    await dialog.getByLabel(copy.keyField, { exact: true }).fill(FAKE_KEY);
    await dialog.getByRole("button", { name: copy.saveStart }).click();
  }
  await expect(page.locator('.cs-seat[data-seat="0"]')).toHaveAttribute("data-status", "done", { timeout: 20_000 });
}

/** Every model name on the stage fits its own box, and the box is inside its seat header. */
async function expectModelsFit(page: Page, { realChips = false }: { realChips?: boolean } = {}): Promise<void> {
  const models: Locator = page.locator(".seat-unit__model");
  await expect(models).toHaveCount(MODELS.length);
  // The longest chip is put in place of the real one, so the narrowest header is measured whatever the mock's timing was.
  if (!realChips) {
    await page.evaluate((chip) => {
      for (const label of Array.from(document.querySelectorAll(".seat-unit__status .status-chip__text"))) label.textContent = chip;
    }, LONGEST_CHIP);
  }
  // The name is refitted when its header changes width (a ResizeObserver, a frame later).
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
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

/**
 * AGE-208: the "Still thinking · 45 s" chip is the widest the header ever holds. A seat that has waited past
 * THINK_LONG_MS shows it for real (the page clock is moved on, the third model is still held), and the model
 * beside it is shortened in the middle with "…" to the room it has, never cut at its end.
 */
for (const locale of ["en", "tr"] as const) {
  for (const [label, size] of [
    ["desktop 1440×900", { width: 1440, height: 900 }],
    ["phone 390×844", { width: 390, height: 844 }],
  ] as const) {
    test.describe(`AGE-208 · model name beside the long-thinking chip, ${locale}`, () => {
      test(label, async ({ page }) => {
        test.setTimeout(120_000);
        await page.setViewportSize(size);
        await page.clock.install();
        await startLongNamedSession(page, locale, 12_000);
        // The held seat has waited past THINK_LONG_MS (20 s) with no first token.
        await page.clock.fastForward(25_000);
        const slow = page.locator('.cs-seat[data-seat="2"]');
        await expect(slow.locator(".status-chip")).toHaveText(COPY[locale].longChip);
        // The name is refitted a frame after the chip changes; the check waits for it rather than racing it.
        await expect(() => expectModelsFit(page, { realChips: true })).toPass({ timeout: 5_000 });
        // The held seat's name keeps its end: a cut in the middle, or all of it.
        const text = (await slow.locator(".seat-unit__model").textContent()) ?? "";
        const bare = SLOW_MODEL.replace(/^[^/]+\//, "");
        expect(text === bare || (text.includes("…") && text.endsWith(bare.slice(-2))), `"${text}" is not a middle cut of "${bare}"`).toBe(true);
        // Light and dark (the theme follows the system): the name fits in both, and the screens are kept for a look.
        for (const scheme of ["light", "dark"] as const) {
          await page.emulateMedia({ colorScheme: scheme });
          await expect(page.locator("html")).toHaveAttribute("data-theme", scheme);
          await expect(() => expectModelsFit(page, { realChips: true })).toPass({ timeout: 5_000 });
          await page.screenshot({ path: `test-results/age208-${locale}-${size.width}-${scheme}.png`, fullPage: true });
        }
      });
    });
  }
}
