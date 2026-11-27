// AGE-71, optional: one real session against a local OpenAI-compatible gateway (LiteLLM).
//
//   LITELLM_KEY=$(cat ~/.config/agentic/litellm-key) npm run e2e -- e2e/real-model.spec.ts --project=chromium
//
// Without LITELLM_KEY the spec is skipped. The key is only ever typed into the key field of the
// model form: it is set from the page (so no action log carries it), traces and videos are off, and
// every message that leaves the test is scrubbed. Screenshots show the hall and the inspector, never
// the settings form.
import { test as base, expect } from "@playwright/test";
import { pressReplay } from "./session.ts";

const KEY = process.env.LITELLM_KEY?.trim() ?? "";
const BASE_URL = process.env.LITELLM_URL ?? "http://localhost:4000/v1";
const MODELS = (process.env.LITELLM_MODELS ?? "evren/gemma-4-31b,evren/qwen3.8-flash-next,evren/deepseek-v4.1-flash").split(",");

const test = base;
test.use({ trace: "off", video: "off", screenshot: "off" });
test.skip(KEY === "", "set LITELLM_KEY to run the real-model session");

const scrub = (text: string) => (KEY === "" ? text : text.split(KEY).join("<key>"));

test("a real session: calls show their time and each seat finishes on its own", async ({ page }, info) => {
  test.setTimeout(15 * 60_000);
  try {
    await page.goto("/#settings/models");
    const settings = page.locator("dialog.settings");
    await expect(settings).toBeVisible();
    for (const model of [...new Set(MODELS)]) {
      await settings.getByRole("button", { name: /Add your first model|Add model/ }).first().click();
      await settings.getByRole("button", { name: /^Custom endpoint/ }).click();
      await settings.getByLabel("Base URL", { exact: true }).fill(BASE_URL);
      await settings.getByRole("radio", { name: "Bearer", exact: true }).click();
      const field = settings.getByLabel("API key", { exact: true });
      if ((await field.count()) > 0) {
        await field.evaluate((input, value) => {
          const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
          set?.call(input, value);
          input.dispatchEvent(new Event("input", { bubbles: true }));
        }, KEY);
      }
      await settings.getByLabel("Model", { exact: true }).fill(model);
      await settings.getByRole("button", { name: "Save", exact: true }).click();
      await expect(settings.locator("li.model-row").filter({ hasText: model })).toHaveCount(1);
    }
    await page.keyboard.press("Escape");

    await page.locator("#setup-question").fill("Should a city close its main street to cars on weekends? Answer in about 60 words.");
    for (const [n, model] of MODELS.entries()) {
      const chip = page.locator(`#seat-chip-${n}`);
      await chip.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
      await chip.click();
      await page.getByRole("option", { name: model }).first().dispatchEvent("click");
    }
    const referee = page.locator("#setup-referee");
    await referee.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
    await referee.click();
    await page.getByRole("option", { name: /No referee/ }).dispatchEvent("click");
    await page.getByRole("button", { name: /Start the council/ }).click();

    // First answer round: when does each seat turn to "done"?
    const stage = (n: number) => page.locator(`.cs-seat[data-seat="${n}"]`);
    const doneAt = new Map<number, number>();
    // AGE-72: what each card showed while its call ran: the lengths of the streamed reply, and whether a thought was offered.
    const lengths = new Map<number, Set<number>>();
    const thoughts = new Set<number>();
    let proved = false;
    const started = Date.now();
    while (doneAt.size < MODELS.length && Date.now() - started < 5 * 60_000) {
      for (let n = 0; n < MODELS.length; n += 1) {
        if (doneAt.has(n)) continue;
        if ((await stage(n).getAttribute("data-status")) === "done") {
          doneAt.set(n, Date.now() - started);
          continue;
        }
        const card = stage(n).locator(".cs-card");
        const toggle = card.locator(".cs-card-think");
        if ((await toggle.count()) > 0) thoughts.add(n);
        const live = card.locator('.cs-card-text[data-live="true"]');
        if ((await live.count()) > 0) {
          const text = (await live.first().textContent({ timeout: 1000 }).catch(() => "")) ?? "";
          if (text !== "") lengths.set(n, (lengths.get(n) ?? new Set<number>()).add(text.length));
          if (!proved && text.length > 20 && (await toggle.count()) > 0) {
            // The thought streams apart from the reply: open it and keep the picture.
            proved = true;
            await toggle.click();
            await page.waitForTimeout(150);
            await page.screenshot({ path: info.outputPath("hall-streaming-thought.png") });
            await toggle.click();
            await page.screenshot({ path: info.outputPath("hall-streaming-reply.png") });
          }
        }
      }
      await page.waitForTimeout(100);
    }
    info.annotations.push({ type: "streamed-lengths", description: JSON.stringify([...lengths.entries()].map(([n, set]) => [n, set.size])) });
    expect(thoughts.size, "a thinking model offers its thought while it runs").toBeGreaterThan(0);
    expect(Math.max(...[...lengths.values()].map((set) => set.size)), "a card's text grows in several steps").toBeGreaterThanOrEqual(3);
    const times = [...doneAt.values()];
    info.annotations.push({ type: "answer-done-ms", description: JSON.stringify([...doneAt.entries()]) });
    expect(times).toHaveLength(MODELS.length);
    expect(Math.max(...times) - Math.min(...times), "the seats finish at different times").toBeGreaterThan(300);
    await page.screenshot({ path: info.outputPath("hall-after-answers.png") });

    await expect(page.locator(".result")).toBeVisible({ timeout: 12 * 60_000 });
    await page.screenshot({ path: info.outputPath("result.png") });
    await page.getByRole("button", { name: "Inspect the process" }).click();
    await expect(page.getByRole("tab", { name: "Inspector" })).toBeVisible();
    await pressReplay(page, "To end");
    const calls = page.getByRole("listbox", { name: "Calls" }).getByRole("option");
    await expect(calls.first()).toBeVisible();
    const texts = await calls.allInnerTexts();
    expect(texts.length).toBeGreaterThanOrEqual(MODELS.length * 4);
    for (const text of texts) expect(text).not.toMatch(/\b0 ms\b/);
    await page.screenshot({ path: info.outputPath("inspector.png") });
  } catch (error) {
    const failure = error instanceof Error ? error : new Error(String(error));
    throw new Error(scrub(failure.message));
  }
});
