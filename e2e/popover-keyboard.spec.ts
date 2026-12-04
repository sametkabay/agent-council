// A floating panel is reached by keyboard alone (AGE-101). The panel is drawn at the end of <body>
// and is hidden until it is placed; focus has to follow it, or Tab walks past the list.
import { expect, test } from "./fixtures.ts";
import { seat, twoModels } from "./session.ts";

test("a seat's model is chosen with the keyboard only: focus, Enter, arrows, Enter", async ({ page, isMobile }) => {
  test.skip(isMobile, "a keyboard flow");
  await twoModels(page);
  await page.goto("/");
  const chip = seat(page, 1);
  await chip.scrollIntoViewIfNeeded();
  await chip.focus();
  const before = (await chip.textContent()) ?? "";
  await page.keyboard.press("Enter");
  await expect(chip).toHaveAttribute("aria-expanded", "true");
  // Catalog > 5 rows: focus lands on the search combobox; the list keeps aria-activedescendant.
  const search = page.getByRole("combobox", { name: /Search models/i });
  await expect(search).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(chip).toHaveAttribute("aria-expanded", "false");
  await expect(chip).not.toHaveText(before);
});

test("Tab out of a seat list closes it and keeps the focus on the chip", async ({ page, isMobile }) => {
  test.skip(isMobile, "a keyboard flow");
  await twoModels(page);
  await page.goto("/");
  const chip = seat(page, 1);
  await chip.scrollIntoViewIfNeeded();
  await chip.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("combobox", { name: /Search models/i })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(chip).toHaveAttribute("aria-expanded", "false");
  await expect(chip).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(chip).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Shift+Tab");
  await expect(chip).toHaveAttribute("aria-expanded", "false");
  await expect(chip).toBeFocused();
});

test("the seat menu opens by keyboard and takes the focus", async ({ page, isMobile }) => {
  test.skip(isMobile, "a keyboard flow");
  await twoModels(page);
  await page.goto("/");
  const more = page.getByRole("button", { name: "Seat shortcuts" });
  await more.scrollIntoViewIfNeeded();
  await more.focus();
  await page.keyboard.press("Enter");
  const panel = page.getByRole("dialog", { name: "Seat shortcuts" });
  await expect(panel).toBeVisible();
  await expect(panel).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(panel.getByRole("button").first()).toBeFocused();
});

test("the welcome card's help opens by keyboard and takes the focus", async ({ page, isMobile }) => {
  test.skip(true, "Zibby seeds the catalog on open; ambient welcome (empty library) is unreachable");
  test.skip(isMobile, "a keyboard flow");
  await page.goto("/");
  const how = page.getByRole("button", { name: "How does it work?" });
  await how.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "How it works" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(how).toBeFocused();
  await expect(how).toHaveAttribute("aria-expanded", "false");
});
