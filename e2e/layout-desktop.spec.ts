// AGE-70: on a desktop screen the page does not scroll; only the log panel does. The header spans the full width.
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { chooseReferee, chooseSeat, form, mockCouncil, pressReplay, question, startButton, twoModels } from "./session.ts";

test.use({ viewport: { width: 1440, height: 900 }, locale: "en-US" });

const page_ = (page: Page) =>
  page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight: window.innerHeight,
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    bodyScrollHeight: document.body.scrollHeight,
  }));

async function expectHeaderFlush(page: Page) {
  const bar = await page.locator("header.topbar").boundingBox();
  const width = await page.evaluate(() => document.documentElement.clientWidth);
  expect(bar).not.toBeNull();
  if (!bar) return;
  expect(Math.abs(bar.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(bar.x + bar.width - width)).toBeLessThanOrEqual(1);
  // The bar keeps its full height (`--bar-h`); a flex shell must not squeeze it.
  const barH = await page.evaluate(() =>
    parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--bar-h")) || 56,
  );
  expect(Math.abs(bar.height - barH)).toBeLessThanOrEqual(1);
  // The last control of the bar sits near the right edge, not stranded in the middle.
  const last = await page.locator("header.topbar button").last().boundingBox();
  expect(last).not.toBeNull();
  if (last) expect(width - (last.x + last.width)).toBeLessThanOrEqual(80);
}

async function expectNoPageScroll(page: Page) {
  const m = await page_(page);
  expect(m.scrollHeight).toBeLessThanOrEqual(m.innerHeight);
  expect(m.scrollWidth).toBeLessThanOrEqual(m.innerWidth);
}

async function expectStageFits(page: Page) {
  // The stage column itself does not scroll at the target size: the table is fixed in view.
  const s = await page.locator(".rv-main").evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight }));
  expect(s.sh).toBeLessThanOrEqual(s.ch + 1);
}

async function expectLogScrolls(page: Page) {
  await page.getByRole("tab", { name: "Log" }).click();
  const panel = page.locator("#rv-shell-panel-log");
  await expect(panel).toBeVisible();
  await expect(panel.locator(".ins-row").first()).toBeVisible();
  const log = await panel.evaluate((el) => {
    // The scrolling element is the panel or the first scrollable box inside it.
    const candidates = [el, ...Array.from(el.querySelectorAll<HTMLElement>("*"))];
    const box = candidates.find((node) => {
      const overflowY = getComputedStyle(node).overflowY;
      return (overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight;
    });
    return box ? { scrollable: true, overflowY: getComputedStyle(box).overflowY, scrollHeight: box.scrollHeight, clientHeight: box.clientHeight } : { scrollable: false };
  });
  expect(log.scrollable).toBe(true);
  await expectNoPageScroll(page);
}

test.describe("AGE-70 · desktop layout at 1440×900", () => {
  test("running: header is flush, the page is fixed, the log scrolls on its own", async ({ page }) => {
    await mockCouncil(page);
    // Holds every provider call until the running screen has been measured.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await twoModels(page);
    await page.route("https://api.openai.com/**", async (route) => {
      await gate;
      await route.fallback();
    });
    await page.goto("/");
    await expect(form(page)).toBeVisible();
    await expectHeaderFlush(page);
    await question(page).fill("Should the main street close at weekends?");
    for (const n of [0, 1, 2]) await chooseSeat(page, n, /gpt-x/);
    await chooseReferee(page, /No referee/);
    await startButton(page).click();
    const needsKey = page.locator(".error-summary").getByRole("button", { name: "Enter the key" });
    if (await needsKey.isVisible().catch(() => false)) {
      await needsKey.click();
      const dialog = page.locator("dialog[open]").filter({ hasText: "Enter the API key" });
      await dialog.getByLabel("API key", { exact: true }).fill("sk-test-0000");
      await dialog.getByRole("button", { name: "Save and start" }).click();
    }
    await expect(page.getByRole("list", { name: "Progress of the council" })).toBeVisible();
    await expect(page.locator(".app")).toHaveAttribute("data-screen", "running");
    await expectHeaderFlush(page);
    await expectNoPageScroll(page);
    release();
    await page.getByRole("button", { name: "Skip animation" }).click({ timeout: 5_000 }).catch(() => undefined);
    await expect(page.locator(".result")).toBeVisible({ timeout: 60_000 });
    // The result screen: the header is still flush.
    await expectHeaderFlush(page);

    // The finished session, opened in the inspector: fixed page, scrolling log.
    await page.getByRole("button", { name: "Inspect the process" }).click();
    await expect(page.locator(".rv")).toBeVisible();
    await pressReplay(page, "To end");
    await expectHeaderFlush(page);
    await expectNoPageScroll(page);
    await expectLogScrolls(page);
    await expectHeaderFlush(page);
  });

  test("replay of the sample record: the stage stays put while the log scrolls", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "History", exact: true }).click();
    await page.locator("dialog.hd[open]").getByRole("button", { name: /Sample record/ }).click();
    await expect(page.locator(".rv")).toBeVisible();
    await pressReplay(page, "To end");
    await expectHeaderFlush(page);
    await expectNoPageScroll(page);
    await expectStageFits(page);
    await expectLogScrolls(page);
    const stage = await page.locator(".rv-main").boundingBox();
    await page.locator("#rv-shell-panel-log").evaluate((el) => el.scrollTo(0, 99999));
    expect(await page.locator(".rv-main").boundingBox()).toEqual(stage);
  });

  test.describe("wider than the content column", () => {
    test.use({ viewport: { width: 1920, height: 1080 } });
    test("replay at 1920×1080: the header still reaches both edges and the page is fixed", async ({ page }) => {
      await page.goto("/");
      await page.getByRole("button", { name: "History", exact: true }).click();
      await page.locator("dialog.hd[open]").getByRole("button", { name: /Sample record/ }).click();
      await expect(page.locator(".rv")).toBeVisible();
      await expectHeaderFlush(page);
      await expectNoPageScroll(page);
    });
  });
});

// AGE-77: `--stage-chrome` carries a rem part, so a larger root font keeps the stage column from overflowing.
test.describe("AGE-77 · replay stage with a larger root font", () => {
  const cases: Array<{ width: number; height: number; root: number }> = [
    { width: 1440, height: 900, root: 18 },
    { width: 1920, height: 1080, root: 18 },
    { width: 1536, height: 864, root: 18 },
    { width: 1440, height: 900, root: 20 },
    { width: 1920, height: 1080, root: 20 },
  ];
  for (const { width, height, root } of cases) {
    test(`replay at ${width}×${height} with a ${root}px root font: the stage column does not overflow`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto("/");
      // `:root` in global.css outranks a bare `html` rule, so the override needs `!important`.
      await page.addStyleTag({ content: `:root { font-size: ${root}px !important; }` });
      await page.getByRole("button", { name: "History", exact: true }).click();
      await page.locator("dialog.hd[open]").getByRole("button", { name: /Sample record/ }).click();
      await expect(page.locator(".rv")).toBeVisible();
      await pressReplay(page, "To end");
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe(`${root}px`);
      await expectNoPageScroll(page);
      await expectStageFits(page);
    });
  }
});
