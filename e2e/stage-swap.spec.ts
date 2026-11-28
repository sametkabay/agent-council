// The stage chunk arrives after the composer is on screen. When it replaces its skeleton, a page the
// reader has scrolled must stay where it is (AGE-96): WebKit lowers the scroll offset by the height
// of a block that is removed above the viewport, and the first press on a floating list then fell
// on a page that had moved by itself. Also: a list opened by a press answers Esc, although Safari
// does not focus a button that is pressed.
import { expect, test } from "./fixtures.ts";
import { twoModels } from "./session.ts";

test.use({ viewport: { width: 390, height: 844 } });

test("the page does not move when the stage replaces its skeleton", async ({ page }) => {
  await twoModels(page);
  await page.route("**/assets/CouncilHall-*.js", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_200));
    // Not cached: the next test of the worker must wait for the chunk too.
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), "cache-control": "no-store" } });
  });
  // Not "load": the load event of WebKit waits for an import that has begun, and the skeleton would be gone.
  await page.goto("/", { waitUntil: "commit" });
  const skeleton = page.locator(".cs-skeleton");
  await expect(skeleton).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const before = await page.evaluate(() => Math.round(window.scrollY));
  expect(before).toBeGreaterThan(100);
  await expect(skeleton).toHaveCount(0, { timeout: 10_000 });
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => Math.round(window.scrollY))).toBe(before);
  // The first press opens the list and it stays open.
  const referee = page.locator("#setup-referee");
  await referee.click();
  await expect(referee).toHaveAttribute("aria-expanded", "true");
  await page.waitForTimeout(300);
  await expect(referee).toHaveAttribute("aria-expanded", "true");
});

test("a list opened by a press answers Esc and the trigger keeps the focus", async ({ page }) => {
  await twoModels(page);
  await page.goto("/");
  const referee = page.locator("#setup-referee");
  await referee.scrollIntoViewIfNeeded();
  await referee.click();
  await expect(referee).toHaveAttribute("aria-expanded", "true");
  await expect(referee).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(referee).toHaveAttribute("aria-expanded", "false");
  await expect(referee).toBeFocused();
});
