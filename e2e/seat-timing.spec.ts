// AGE-71: call times and the state of each seat while a session runs. A slow seat must not hold the fast ones in "writing", and the inspector shows how long each call really took.
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { addModel, FAKE_KEY, mockProvider } from "./helpers.ts";
import { chooseReferee, chooseSeat, form, pressReplay, showInspectorTab, question, startButton } from "./session.ts";

const FAST_MS = 300;
const SLOW_MS = 2500;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Same replies as `mockCouncil`, but `gpt-slow` takes SLOW_MS for every call and `gpt-fast` FAST_MS. */
async function mockUnevenCouncil(page: Page): Promise<void> {
  let answers = 0;
  const reply = (text: string) => ({ json: { choices: [{ message: { role: "assistant", content: text } }] } });
  await mockProvider(page, "https://api.openai.com/**", async ({ body }) => {
    const parsed = JSON.parse(body ?? "{}") as { model?: string; messages?: Array<{ role: string; content: string }> };
    await wait(parsed.model === "gpt-slow" ? SLOW_MS : FAST_MS);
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

test.describe("AGE-71 · per-seat timing and status", () => {
  test("a fast seat is done before the slow one, and the inspector times are real", async ({ page }) => {
    test.setTimeout(120_000);
    await mockUnevenCouncil(page);
    await addModel(page, "OpenAI", "gpt-fast");
    await addModel(page, "OpenAI", "gpt-slow");
    await page.evaluate(() => sessionStorage.clear());

    await page.goto("/");
    await expect(form(page)).toBeVisible();
    await question(page).fill("Should the main street close at weekends?");
    await chooseSeat(page, 0, /gpt-fast/);
    await chooseSeat(page, 1, /gpt-fast/);
    await chooseSeat(page, 2, /gpt-slow/);
    await chooseReferee(page, /No referee/);
    await startButton(page).click();
    const needsKey = page.locator(".error-summary").getByRole("button", { name: "Enter the key" });
    if (await needsKey.isVisible().catch(() => false)) {
      await needsKey.click();
      const dialog = page.locator("dialog[open]").filter({ hasText: "Enter the API key" });
      await dialog.getByLabel("API key", { exact: true }).fill(FAKE_KEY);
      await dialog.getByRole("button", { name: "Save and start" }).click();
    }

    const stageSeat = (n: number) => page.locator(`.cs-seat[data-seat="${n}"]`);
    // The slow seat is still writing when the fast ones have handed in their answers.
    await expect(stageSeat(0)).toHaveAttribute("data-status", "done", { timeout: 20_000 });
    await expect(stageSeat(1)).toHaveAttribute("data-status", "done");
    await expect(stageSeat(2)).toHaveAttribute("data-status", "writing");
    await expect(stageSeat(0).locator(".live-text")).toContainText("Answer");
    await expect(stageSeat(2).locator(".live-text")).toHaveCount(0);
    // And it gets there too.
    await expect(stageSeat(2)).toHaveAttribute("data-status", "done", { timeout: 20_000 });

    await page.getByRole("button", { name: "Skip animation" }).click({ timeout: 5_000 }).catch(() => undefined);
    await expect(page.locator(".result")).toBeVisible({ timeout: 90_000 });
    await page.getByRole("button", { name: "Inspect the process" }).click();
    await expect(page.getByRole("tab", { name: "Inspector" })).toBeVisible();
    await pressReplay(page, "To end");
    await showInspectorTab(page);

    const calls = page.getByRole("listbox", { name: "Calls" }).getByRole("option");
    await expect(calls.first()).toBeVisible();
    const texts = await calls.allInnerTexts();
    expect(texts.length).toBeGreaterThanOrEqual(12);
    // No call shows 0 ms; the slow seat's calls show seconds, the fast ones hundreds of milliseconds.
    for (const text of texts) expect(text).not.toMatch(/\b0 ms\b/);
    // Four calls of the slow seat (answer, critique, revision, critique) take about 2.5 s each.
    expect(texts.filter((text) => /\b\d[.,]\d+ s\b/.test(text)).length).toBeGreaterThanOrEqual(4);
    expect(texts.some((text) => /\b\d{3} ms\b/.test(text))).toBe(true);
  });
});
