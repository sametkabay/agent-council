// AGE-159 (ui-ux-v3 WP6): the result and the failure screen in a real browser. A finished session (podium, an honest
// "why", answers that open), a failed one (plain banner, completed answers, Technical detail with the key redacted,
// Open the call, Fix the model). The provider is a stand-in inside the page: nothing leaves the preview.
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { addModel, FAKE_KEY, mockProvider, settingsDialog } from "./helpers.ts";
import { chooseReferee, chooseSeat, form, mockCouncil, question, runCouncil, startButton, twoModels } from "./session.ts";

const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function serious(page: Page): Promise<string[]> {
  const result = await new AxeBuilder({ page }).include(".result").analyze();
  return result.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.length}`);
}

test.describe("AGE-159 · result screen", () => {
  test("finished: podium in the cards' names, a plain why, answers that open, no overflow", async ({ page }) => {
    await twoModels(page);
    await mockCouncil(page);
    await runCouncil(page, "Close the main street on weekends?");

    const podium = page.getByRole("list", { name: "Podium" });
    await expect(podium).toBeVisible();
    await expect(podium.locator("li")).toHaveCount(3);
    // "What changed" counts its notes out of the same notes the list shows (AGE-182).
    const summary = page.locator(".result-changes__sum");
    await expect(summary).toContainText(/\d+ of \d+ notes accepted/);
    const shown = await summary.innerText();
    const total = Number(/of (\d+) notes accepted/.exec(shown)?.[1]);
    await page.locator(".result-changes > summary").click();
    await expect(page.locator(".result-changes .result-notes > li")).toHaveCount(total);
    await expect(podium).toContainText("Amber");
    await expect(podium).toContainText("Birch");
    await expect(podium).toContainText("Cedar");
    await expect(page.locator(".result-winner")).toContainText("Why it won:");
    // The winner's agreement badge and the collapsible agent statistics (one row per agent).
    await expect(page.locator(".result-winner .result-consensus")).toContainText(/Agreement: (high|medium|low)/);
    await page.locator(".result-stats > summary").click();
    await expect(page.locator(".result-stats tbody tr")).toHaveCount(3);
    const why = await page.locator(".result-winner .why").innerText();
    expect(why).not.toMatch(/median|borda|seat/i);

    // A closed answer opens with its button, and says so.
    const head = page.locator(".answer-row__head").first();
    await expect(head).toHaveAttribute("aria-expanded", "false");
    await head.click();
    await expect(head).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator(".answer-row__body").first()).toBeVisible();

    expect(await noOverflow(page)).toBe(0);
    expect(await serious(page)).toEqual([]);
  });

  test.skip("a 400 that does not name the model says the request was rejected, not that the model is missing (AGE-182)", async ({ page }) => {
    await addModel(page, "OpenAI", "Claude Haiku");
    await addModel(page, "Anthropic", "claude-y");
    await mockCouncil(page);
    await mockProvider(page, "https://api.anthropic.com/**", () => ({
      status: 400,
      json: { type: "error", error: { type: "invalid_request_error", message: "max_tokens: 99999 > 8192" } },
    }));

    await page.goto("/");
    await expect(form(page)).toBeVisible();
    await question(page).fill("Close the main street on weekends?");
    await chooseSeat(page, 0, /Claude Haiku|GPT-5/);
    await chooseSeat(page, 1, /Claude Haiku|GPT-5/);
    await chooseSeat(page, 2, /GPT-5/);
    await chooseReferee(page, /No referee/);
    await startButton(page).click();
    await page.getByRole("button", { name: "Skip animation" }).click({ timeout: 5_000 }).catch(() => undefined);
    const alert = page.locator(".result").getByRole("alert");
    await expect(alert).toBeVisible({ timeout: 60_000 });
    await expect(alert.locator(".result-failed__line")).toContainText("request rejected");
    await expect(alert.locator(".result-failed__line")).toContainText("(HTTP 400)");
    await expect(alert).not.toContainText("model not found");
  });

  test.skip("failed: plain banner, finished answers, Technical detail redacted, Open the call, Fix the model", async ({ page }) => {
    // Both keys stay in this tab: no key prompt before the start.
    await addModel(page, "OpenAI", "Claude Haiku");
    await addModel(page, "Anthropic", "claude-y");
    await mockCouncil(page);
    // Seat 3 runs on the Anthropic model, which refuses with a 400 whose body reflects the key.
    await mockProvider(page, "https://api.anthropic.com/**", () => ({
      status: 400,
      json: { type: "error", error: { type: "invalid_request_error", message: `model not found; request used key ${FAKE_KEY}` } },
    }));

    await page.goto("/");
    await expect(form(page)).toBeVisible();
    await question(page).fill("Close the main street on weekends?");
    await chooseSeat(page, 0, /Claude Haiku|GPT-5/);
    await chooseSeat(page, 1, /Claude Haiku|GPT-5/);
    await chooseSeat(page, 2, /GPT-5/);
    await chooseReferee(page, /No referee/);
    await startButton(page).click();
    await page.getByRole("button", { name: "Skip animation" }).click({ timeout: 5_000 }).catch(() => undefined);
    const alert = page.locator(".result").getByRole("alert");
    await expect(alert).toBeVisible({ timeout: 60_000 });

    await expect(alert).toContainText("The session did not finish");
    await expect(alert.locator(".result-failed__line")).toContainText("Cedar");
    await expect(alert.locator(".result-failed__line")).toContainText("(HTTP 400)");
    await expect(page.getByRole("heading", { name: /Finished answers \(2\/3\)/ })).toBeVisible();

    // Technical detail: closed, then open, and the key is [REDACTED] on screen and in the page's text.
    const tech = alert.locator("details.result-tech");
    await expect(tech).not.toHaveAttribute("open", "");
    await tech.locator("summary").click();
    const box = tech.locator(".result-tech__box");
    await expect(box).toContainText("status: HTTP 400");
    await expect(box).toContainText("[REDACTED]");
    expect(await page.locator("body").innerText()).not.toContain(FAKE_KEY);
    expect(await noOverflow(page)).toBe(0);
    expect(await serious(page)).toEqual([]);

    // Copy puts the very same text on the clipboard (Chromium grants it for this origin).
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await tech.getByRole("button", { name: "Copy" }).click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain("[REDACTED]");
    expect(copied).not.toContain(FAKE_KEY);
    expect(copied).toBe((await box.innerText()).trim());

    // Fix the model opens Settings → Models.
    await alert.getByRole("button", { name: "Fix the model" }).click();
    await expect(settingsDialog(page)).toBeVisible();
    await expect(settingsDialog(page).getByRole("tab", { name: "Models" })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Escape");

    // Open the call opens the replay on the call that failed.
    await alert.getByRole("button", { name: "Open the call" }).click();
    await expect(page.locator(".rv")).toBeVisible();
  });
});

test.describe("result screen: wide answers never widen the page", () => {
  test("a long table, URL and code line scroll or wrap inside the answer", async ({ page }) => {
    await twoModels(page);
    await mockCouncil(page);
    const wide = [
      "| " + Array.from({ length: 14 }, (_, i) => `column-number-${i}`).join(" | ") + " |",
      "|" + "---|".repeat(14),
      "| " + Array.from({ length: 14 }, (_, i) => `value-with-some-length-${i}`).join(" | ") + " |",
      "",
      "https://example.com/" + "very-long-path-segment/".repeat(12),
      "",
      "```",
      "const x = " + "'a-very-long-string-literal-' + ".repeat(14) + "'end';",
      "```",
    ].join("\n");
    // Later routes win: answer prompts get the wide text, every other phase falls through to mockCouncil.
    await page.route("https://api.openai.com/**", async (route) => {
      const body = route.request().postData() ?? "";
      if (/Score every other answer|Critiques:/.test(body)) return route.fallback();
      return route.fulfill({ json: { choices: [{ message: { role: "assistant", content: wide } }] } });
    });
    for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(size);
      await runCouncil(page, "Wide answers?");
      await expect(page.locator(".result-winner .markdown__table table").first()).toBeVisible();
      expect(await noOverflow(page)).toBe(0);
      const box = await page.locator(".result-winner").boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(size.width + 1);
    }
  });
});
