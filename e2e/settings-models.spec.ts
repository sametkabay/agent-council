// E4, E5, E8: Settings → Models and Data. Providers are answered by `mockProvider`; the only key is a fake.
import { readFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { dumpIndexedDb, FAKE_KEY, mockProvider, settingsDialog, settingsOpen } from "./helpers.ts";

const rows = (page: Page) => settingsDialog(page).locator("li.model-row");

async function openModels(page: Page) {
  await page.goto("/#settings/models");
  return settingsOpen(page);
}

test.describe("E4 · add a preset model", () => {
  test("a key and a model id, Test, Save; the second model of the provider asks for no key", async ({ page }) => {
    const seen = await mockProvider(page, "https://api.openai.com/**", () => ({ json: { data: [{ id: "gpt-x" }] } }));
    const dialog = await openModels(page);

    await dialog.getByRole("button", { name: "Add your first model" }).click();
    await dialog.getByRole("button", { name: /^OpenAI/ }).click();
    await expect(dialog.getByRole("heading", { name: "Add model · OpenAI" })).toBeVisible();
    await dialog.getByLabel("API key", { exact: true }).fill(FAKE_KEY);
    await dialog.getByLabel("Model", { exact: true }).fill("gpt-x");

    await dialog.getByRole("button", { name: "Test connection" }).click();
    await expect(dialog.getByTestId("form-test")).toContainText(/Tested · \d+ ms/);
    expect(seen.at(-1)?.headers.authorization).toBe(`Bearer ${FAKE_KEY}`);

    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog.getByText("Model added: gpt-x")).toBeVisible();
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("In this tab");
    await expect(rows(page).first()).toContainText(/Tested · \d+ ms/);

    // The second OpenAI model shows the saved-key row and no key field.
    await dialog.getByRole("button", { name: "Add model" }).click();
    await dialog.getByRole("button", { name: /^OpenAI/ }).click();
    await expect(dialog.getByTestId("saved-key")).toContainText("A saved OpenAI key will be used");
    await expect(dialog.getByLabel("API key", { exact: true })).toHaveCount(0);
    await dialog.getByLabel("Model", { exact: true }).fill("gpt-y");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(rows(page)).toHaveCount(2);

    // The fake key is in this tab's session storage and nowhere else: not in the page, not in IndexedDB.
    expect(await page.content()).not.toContain(FAKE_KEY);
    expect(await dumpIndexedDb(page)).not.toContain(FAKE_KEY);
    expect(await page.evaluate(() => JSON.stringify(Object.entries(localStorage)))).not.toContain(FAKE_KEY);
  });

  test("a model survives a reload, its key stays for the tab, Undo brings a deleted one back", async ({ page }) => {
    await mockProvider(page, "https://api.openai.com/**", () => ({ json: { data: [] } }));
    const dialog = await openModels(page);
    await dialog.getByRole("button", { name: "Add your first model" }).click();
    await dialog.getByRole("button", { name: /^OpenAI/ }).click();
    await dialog.getByLabel("API key", { exact: true }).fill(FAKE_KEY);
    await dialog.getByLabel("Model", { exact: true }).fill("gpt-x");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(rows(page)).toHaveCount(1);

    await page.reload();
    await settingsOpen(page);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("In this tab");

    // Delete sits behind the row's "⋯" (ui-ux-v3 §4.9).
    await rows(page).first().getByRole("button", { name: "More actions for gpt-x" }).click();
    await page.getByRole("button", { name: "Delete gpt-x" }).click();
    await expect(rows(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(rows(page)).toHaveCount(1);
  });

  test("closing a form with unsaved changes asks first", async ({ page }) => {
    const dialog = await openModels(page);
    await dialog.getByRole("button", { name: "Add your first model" }).click();
    await dialog.getByRole("button", { name: /^OpenAI/ }).click();
    await dialog.getByLabel("Model", { exact: true }).fill("gpt-x");
    await page.keyboard.press("Escape");
    const ask = page.locator("dialog.confirm");
    await expect(ask).toHaveAttribute("open", "");
    await expect(ask).toContainText("Changes not saved");
    await ask.getByRole("button", { name: "Cancel" }).click();
    await expect(ask).not.toHaveAttribute("open", "");
    await expect(dialog).toHaveAttribute("open", "");
    await expect(dialog.getByLabel("Model", { exact: true })).toHaveValue("gpt-x");
    await page.keyboard.press("Escape");
    await expect(ask).toHaveAttribute("open", "");
    await ask.getByRole("button", { name: "Discard" }).click();
    await expect(dialog).not.toHaveAttribute("open", "");
  });
});

test.describe("E5 · a custom endpoint", () => {
  test("localhost with no auth: Fetch models, pick from the list, Test, Save", async ({ page }) => {
    const seen = await mockProvider(page, "http://localhost:1234/**", () => ({ json: { data: [{ id: "qwen" }, { id: "llama" }] } }));
    const dialog = await openModels(page);
    await dialog.getByRole("button", { name: "Add your first model" }).click();
    await dialog.getByRole("button", { name: /^Custom endpoint/ }).click();
    await dialog.getByRole("radio", { name: "None" }).click();
    await dialog.getByLabel("Base URL", { exact: true }).fill("http://localhost:1234/v1");

    await dialog.getByRole("button", { name: "Fetch models" }).click();
    await expect(dialog.getByText(/2 models found/)).toBeVisible();
    expect(seen[0]?.url).toBe("http://localhost:1234/v1/models");
    expect(seen[0]?.headers.authorization).toBeUndefined();

    const model = dialog.getByLabel("Model", { exact: true });
    await model.focus();
    await page.keyboard.press("ArrowDown");
    const list = page.getByRole("listbox", { name: "Models from the provider" });
    await expect(list.getByRole("option")).toHaveText(["llama", "qwen"]);
    await list.getByRole("option", { name: "qwen" }).click();
    await expect(model).toHaveValue("qwen");

    await dialog.getByRole("button", { name: "Test connection" }).click();
    await expect(dialog.getByTestId("form-test")).toContainText(/Tested · \d+ ms/);
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("No key needed");
    await expect(rows(page).first()).toContainText("localhost:1234");
  });

  test("http://example.com is refused; a CORS block is said in plain words, on the form and on the row", async ({ page }) => {
    await mockProvider(page, "https://gw.example/**", () => ({ abort: true }));
    const dialog = await openModels(page);
    await dialog.getByRole("button", { name: "Add your first model" }).click();
    await dialog.getByRole("button", { name: /^Custom endpoint/ }).click();
    await dialog.getByRole("radio", { name: "None" }).click();
    await dialog.getByLabel("Model", { exact: true }).fill("m");
    await dialog.getByLabel("Base URL", { exact: true }).fill("http://example.com/v1");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog.locator(".error-summary")).toContainText("Use https://");
    await expect(rows(page)).toHaveCount(0);

    await dialog.getByLabel("Base URL", { exact: true }).fill("https://gw.example/v1");
    await dialog.getByRole("button", { name: "Test connection" }).click();
    await expect(dialog.getByTestId("form-test")).toContainText("The provider may not allow browser requests (CORS).");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("Failed: CORS / network error");
  });
});

test.describe("E8 · export and import", () => {
  test("the export has no key; importing it again adds nothing; a file with a key is refused", async ({ page }) => {
    const dialog = await openModels(page);
    await dialog.getByRole("button", { name: "Add your first model" }).click();
    await dialog.getByRole("button", { name: /^OpenAI/ }).click();
    await dialog.getByLabel("API key", { exact: true }).fill(FAKE_KEY);
    await dialog.getByLabel("Model", { exact: true }).fill("gpt-x");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(rows(page)).toHaveCount(1);

    await dialog.getByRole("tab", { name: "Data" }).click();
    const download = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Export" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/\.json$/);
    const path = await file.path();
    const text = await readFile(path, "utf8");
    expect(text).toContain('"model": "gpt-x"');
    expect(text).not.toContain("sk-test");

    await dialog.getByTestId("data-import-input").setInputFiles(path);
    await expect(dialog.getByText("0 added, 1 already there")).toBeVisible();

    await dialog.getByTestId("data-import-input").setInputFiles({
      name: "keyed.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          format: "agent-council/models",
          version: 1,
          exportedAt: "2026-11-27T00:00:00.000Z",
          includesKeys: false,
          models: [{ label: "x", provider: "openai", model: "m", apiKey: FAKE_KEY }],
        }),
      ),
    });
    await expect(dialog.getByText("The file has a key-like value, so it was refused.")).toBeVisible();
    await dialog.getByRole("tab", { name: "Models" }).click();
    await expect(rows(page)).toHaveCount(1);
  });
});

test.describe("layout", () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test("the Models tab and its forms do not scroll sideways at 360 px", async ({ page }) => {
    const dialog = await openModels(page);
    const overflow = () =>
      page.evaluate(() => {
        const root = document.documentElement;
        const body = document.querySelector("dialog.settings .dialog__body") ?? document.querySelector("dialog.settings");
        return { page: root.scrollWidth - root.clientWidth, dialog: body ? body.scrollWidth - body.clientWidth : 0 };
      });
    expect(await overflow()).toEqual({ page: 0, dialog: 0 });
    await dialog.getByRole("button", { name: "Add your first model" }).click();
    expect(await overflow()).toEqual({ page: 0, dialog: 0 });
    await dialog.getByRole("button", { name: /^Custom endpoint/ }).click();
    await dialog.locator("details.model-form__advanced summary").click();
    await dialog.getByRole("button", { name: "Add header" }).click();
    expect(await overflow()).toEqual({ page: 0, dialog: 0 });
  });
});

test.describe("Fetch models button lines up with the Model input at 1440 px", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const theme of ["light", "dark"] as const) {
    for (const provider of [/^OpenAI/, /^Custom endpoint/]) {
      test(`${theme}, ${String(provider)}: same top and bottom edge (±1 px)`, async ({ page, isMobile }) => {
        test.skip(isMobile, "touch targets are 44 px tall on a coarse pointer; the fine-pointer layout is measured");
        await page.emulateMedia({ colorScheme: theme });
        const dialog = await openModels(page);
        await dialog.getByRole("button", { name: "Add your first model" }).click();
        await dialog.getByRole("button", { name: provider }).click();
        const button = dialog.getByRole("button", { name: "Fetch models" });
        await expect(button).toBeVisible();
        const input = await dialog.getByLabel("Model", { exact: true }).boundingBox();
        const action = await button.boundingBox();
        expect(input).not.toBeNull();
        expect(action).not.toBeNull();
        expect(Math.abs(action!.y - input!.y)).toBeLessThanOrEqual(1);
        expect(Math.abs(action!.y + action!.height - (input!.y + input!.height))).toBeLessThanOrEqual(1);
      });
    }
  }
});

test.describe("tab strip at 390 px", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("all four Settings tabs fit the strip, none is cut off", async ({ page }) => {
    const dialog = await openModels(page);
    const list = dialog.getByRole("tablist");
    const box = await list.boundingBox();
    expect(box).not.toBeNull();
    for (const name of ["General", "Models", "Data", "About"]) {
      const tab = await dialog.getByRole("tab", { name }).boundingBox();
      expect(tab, name).not.toBeNull();
      expect(tab!.x, name).toBeGreaterThanOrEqual(box!.x - 0.5);
      expect(tab!.x + tab!.width, name).toBeLessThanOrEqual(box!.x + box!.width + 0.5);
    }
  });
});

for (const theme of ["light", "dark"] as const) {
  test.describe(`contrast, ${theme}`, () => {
    test("provider cards, a filled list and the form with a failed test are axe-clean", async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await mockProvider(page, "https://gw.example/**", () => ({ status: 401 }));
      const dialog = await openModels(page);
      const scan = async () => {
        const result = await new AxeBuilder({ page })
          .include("dialog.settings")
          .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
          .analyze();
        return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
      };
      await dialog.getByRole("button", { name: "Add your first model" }).click();
      await expect(dialog.getByRole("heading", { name: "Choose a provider" })).toBeVisible();
      expect(await scan()).toEqual([]);

      await dialog.getByRole("button", { name: /^Custom endpoint/ }).click();
      await dialog.locator("details.model-form__advanced summary").click();
      await dialog.getByRole("button", { name: "Add header" }).click();
      await dialog.getByLabel("Base URL", { exact: true }).fill("https://gw.example/v1");
      await dialog.getByLabel("API key", { exact: true }).fill(FAKE_KEY);
      await dialog.getByLabel("Model", { exact: true }).fill("m");
      await dialog.getByRole("button", { name: "Test connection" }).click();
      await expect(dialog.getByTestId("form-test")).toContainText("The key is invalid");
      await dialog.getByRole("button", { name: "Save", exact: true }).click();
      await expect(rows(page)).toHaveCount(1);
      await expect(rows(page).first()).toContainText("Failed: Key rejected");
      expect(await scan()).toEqual([]);

      await dialog.getByRole("tab", { name: "Data" }).click();
      expect(await scan()).toEqual([]);
    });
  });
}
