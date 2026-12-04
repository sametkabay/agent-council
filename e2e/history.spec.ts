// E6 (a whole session, end to end), E9 (History), and the keyboard and size checks of the History drawer and the replay inspector.
import fs from "node:fs/promises";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { dumpIndexedDb, FAKE_KEY, watchLayoutShift } from "./helpers.ts";
import { mockCouncil, pressReplay, runCouncil, twoModels } from "./session.ts";

const drawer = (page: Page): Locator => page.locator("dialog.hd[open]");
const rows = (page: Page): Locator => drawer(page).locator("li.hd__row");
const replayView = (page: Page): Locator => page.locator(".rv");
const inspectorToggle = (page: Page): Locator => page.getByRole("button", { name: "Inspector", exact: true });
const sideCard = (page: Page): Locator => page.locator("#rv-side");

async function openHistory(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(drawer(page)).toBeVisible();
  await expect(drawer(page)).toHaveCSS("opacity", "1");
  return drawer(page);
}

/** The sample record, opened in replay from the History drawer. */
async function openSample(page: Page): Promise<void> {
  await openHistory(page);
  await drawer(page).getByRole("button", { name: /Sample record/ }).click();
  await expect(replayView(page)).toBeVisible();
  await expect(drawer(page)).toHaveCount(0);
}

test.describe("E6 · a whole session", () => {
  test("two models, three seats, no referee: the steps move, the result opens, the inspector shows the process, History keeps it", async ({ page }) => {
    await mockCouncil(page);
    await twoModels(page);
    const cls = await watchLayoutShift(page);
    await runCouncil(page, "Should the main street close at weekends?");

    // The result card, then the inspector from the result.
    await expect(page.locator(".result")).toContainText("Mock reply");
    await expect(page.getByRole("button", { name: /New session|Start another session/ }).first()).toBeVisible();
    await page.getByRole("button", { name: "Inspect the process" }).click();
    await expect(replayView(page)).toBeVisible();
    await expect(page.getByRole("tab", { name: "Inspector" })).toBeVisible();
    await pressReplay(page, "To end");
    await expect(page.locator(".rp-position")).toHaveText(/Step \d+ \/ \d+/);

    // The record is in History, and the fake key never reached the store.
    await page.goto("/");
    await openHistory(page);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("Should the main street close at weekends?");
    expect(await dumpIndexedDb(page)).not.toContain(FAKE_KEY);
    expect(await cls()).toBeLessThan(0.1);
  });
});

test.describe("E9 · History", () => {
  test("the sample record opens in replay, and the inspector opens from it", async ({ page, viewport }) => {
    await page.goto("/");
    await openSample(page);
    await expect(page.getByRole("note")).toContainText("Sample record");
    const wide = (viewport?.width ?? 0) >= 1280;
    const small = (viewport?.width ?? 0) < 768;
    if (small) {
      await page.getByRole("tab", { name: "Inspector" }).click();
      await expect(page.getByText("Calls (")).toBeVisible();
      return;
    }
    if (wide) {
      await expect(sideCard(page)).toBeVisible();
    } else {
      await expect(sideCard(page)).toBeHidden();
      await inspectorToggle(page).click();
      await expect(sideCard(page)).toBeVisible();
    }
    await expect(page.getByText("Calls (")).toBeVisible();
  });

  test("search narrows the list; delete removes a session and Undo brings it back", async ({ page }) => {
    await mockCouncil(page);
    await twoModels(page);
    await runCouncil(page, "Is tea better than coffee?");
    await page.goto("/");
    await openHistory(page);
    await expect(rows(page)).toHaveCount(1);

    const search = drawer(page).getByRole("searchbox", { name: "Search questions" });
    await search.fill("zzz");
    await expect(rows(page)).toHaveCount(0);
    await expect(drawer(page)).toContainText("No session matches");
    await search.fill("TEA");
    await expect(rows(page)).toHaveCount(1);
    await search.fill("");

    // Export and Delete sit behind the row's "⋯" (ui-ux-v3 §4.8).
    await rows(page).first().getByRole("button", { name: "More actions" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(rows(page)).toHaveCount(0);
    await drawer(page).getByRole("button", { name: "Undo" }).click();
    await expect(rows(page)).toHaveCount(1);
    await expect.poll(() => dumpIndexedDb(page)).toContain("Is tea better than coffee?");
  });

  test("an exported record imports back and opens in replay", async ({ page }) => {
    await page.goto("/");
    await openSample(page);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      pressReplay(page, /^Export/),
    ]);
    const path = test.info().outputPath("record.json");
    await download.saveAs(path);
    expect(await fs.readFile(path, "utf8")).not.toContain(FAKE_KEY);

    await page.goto("/");
    await openHistory(page);
    await drawer(page).getByTestId("import-input").setInputFiles(path);
    await expect(replayView(page)).toBeVisible();
    await expect(drawer(page)).toHaveCount(0);
  });

  test("a file that is not a record is refused and the drawer stays", async ({ page }) => {
    await page.goto("/");
    await openHistory(page);
    await drawer(page).getByTestId("import-input").setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from('{"nope":true}') });
    await expect(drawer(page).locator(".banner--danger")).toContainText("not agent-");
    await expect(replayView(page)).toHaveCount(0);
  });

  test("a reload on #history shows the saved sessions, not a skeleton", async ({ page }) => {
    await mockCouncil(page);
    await twoModels(page);
    await runCouncil(page, "Should the main street close at weekends?");
    await expect(page.locator(".result")).toContainText("Mock reply");
    await page.goto("/#history");
    await page.reload();
    await expect(drawer(page)).toBeVisible();
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("Should the main street close at weekends?");
    await expect(drawer(page).locator("[aria-busy=true]")).toHaveCount(0);
  });

  test("#history with no storage shows the empty state, not a skeleton", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, "indexedDB", { value: undefined, configurable: true });
    });
    await page.goto("/#history");
    await expect(drawer(page)).toBeVisible();
    await expect(drawer(page).locator("[aria-busy=true]")).toHaveCount(0);
    await expect(rows(page)).toHaveCount(0);
  });

  test("the setup screen has no demo or import buttons any more", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: /Play the demo|Open demo replay|Import a record/ })).toHaveCount(0);
  });
});

test.describe("keyboard", () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, "a keyboard test");
  });

  test("h opens History with the search focused, and Esc closes it", async ({ page }) => {
    await page.goto("/");
    await page.locator("body").press("h");
    await expect(drawer(page)).toBeVisible();
    const search = drawer(page).getByRole("searchbox", { name: "Search questions" });
    await expect(search).toBeFocused();
    // One focus ring (B26): the search box draws it, the field inside draws none.
    expect(await search.evaluate((input) => getComputedStyle(input).outlineStyle)).toBe("none");
    expect(await drawer(page).locator(".hd__search").evaluate((box) => getComputedStyle(box).boxShadow)).not.toBe("none");
    await page.keyboard.press("Escape");
    await expect(drawer(page)).toHaveCount(0);
  });

  test("opened from the top bar, closing puts focus back on the History button", async ({ page }) => {
    await page.goto("/");
    // By keyboard: Safari does not focus a button on a click, so the click would leave nothing to return to.
    await page.getByRole("button", { name: "History", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(drawer(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(drawer(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "History", exact: true })).toBeFocused();
  });

  test("Tab stays inside the drawer", async ({ page }) => {
    await page.goto("/");
    await openHistory(page);
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press("Tab");
      // A native modal dialog may hand focus to the browser's own UI (<body>); it must never land behind the dialog.
      const stays = await page.evaluate(() => {
        const active = document.activeElement;
        return !active || active === document.body || Boolean(active.closest("dialog.hd"));
      });
      expect(stays, `Tab #${i + 1}`).toBe(true);
    }
  });

  test.describe("the inspector as a drawer (1024 × 768)", () => {
    test.use({ viewport: { width: 1024, height: 768 } });

    test("Alt+I opens it with focus inside, Esc closes it and gives the focus to the Inspector button", async ({ page }) => {
      await page.goto("/");
      await openSample(page);
      await expect(sideCard(page)).toBeHidden();
      await page.keyboard.press("Alt+KeyI");
      await expect(sideCard(page)).toBeVisible();
      await expect(sideCard(page).locator(":focus")).toHaveCount(1);
      await page.keyboard.press("Escape");
      await expect(sideCard(page)).toBeHidden();
      await expect(inspectorToggle(page)).toBeFocused();
    });

    test("Esc closes it from the playback bar as well", async ({ page }) => {
      await page.goto("/");
      await openSample(page);
      await inspectorToggle(page).click();
      await expect(sideCard(page)).toBeVisible();
      await page.locator(".rp-play").focus();
      await page.keyboard.press("Escape");
      await expect(sideCard(page)).toBeHidden();
      await expect(inspectorToggle(page)).toBeFocused();
    });
  });

  test("the drawer layout is left alone at 1280 px", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    await openSample(page);
    await expect(sideCard(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sideCard(page)).toBeVisible();
  });

});

for (const size of [
  { width: 360, height: 740 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
]) {
  test.describe(`E10 · History and replay at ${size.width} px`, () => {
    test.use({ viewport: size });

    test("no horizontal scroll with the drawer open, in replay, and with the inspector open", async ({ page }) => {
      const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      await page.goto("/");
      await openHistory(page);
      expect(await overflow()).toBeLessThanOrEqual(0);
      const box = await drawer(page).boundingBox();
      expect(box && box.x >= 0 && box.x + box.width <= size.width + 0.5).toBe(true);

      await drawer(page).getByRole("button", { name: /Sample record/ }).click();
      await expect(replayView(page)).toBeVisible();
      expect(await overflow()).toBeLessThanOrEqual(0);
      if (size.width >= 768 && size.width < 1280) await inspectorToggle(page).click();
      if (size.width < 768) await page.getByRole("tab", { name: "Inspector" }).click();
      expect(await overflow()).toBeLessThanOrEqual(0);

      // Every control of the playback toolbar stays reachable beside the open inspector.
      if (size.width >= 768) {
        const bar = await page.locator(".rp-toolbar").boundingBox();
        const side = await sideCard(page).boundingBox();
        expect(bar).not.toBeNull();
        if (bar && side && size.width < 1280) expect(bar.x + bar.width).toBeLessThanOrEqual(side.x);
      }
    });
  });
}
