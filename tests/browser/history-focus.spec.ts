import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { chooseInventory } from "./location.ts";

test.beforeEach(async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
});

const focusedTag = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement;
    return active === null ? "none" : `${active.tagName.toLowerCase()}#${active.id}`;
  });

test("Back and Forward leave focus on what replaced the content, never on the page", async ({
  page,
}) => {
  await page.goto("/?city=porto");
  await expect(page.getByRole("heading", { name: "71,634 records" })).toBeVisible();
  const field = page.getByRole("combobox", { name: "Find a tree or place" });
  await field.fill("Tilia");
  await field.press("Enter");
  await expect(page.getByRole("heading", { name: "2,676 records" })).toBeVisible();
  const row = page.getByRole("list", { name: "Tree records" }).getByRole("button").first();
  await row.click();
  const details = page.getByRole("region", { name: "Selected tree details" });
  await expect(details.getByRole("heading", { level: 2 })).toBeFocused();
  // Back closes the record whose heading had focus.
  await page.goBack();
  await expect(details).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "2,676 records" })).toBeFocused();
  // Forward opens it again with its heading focused.
  await page.goForward();
  await expect(details.getByRole("heading", { level: 2 })).toBeFocused();
  // Back to another inventory: focus waits for its results.
  await page.goBack();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "71,634 records" })).toBeVisible();
  await chooseInventory(page, "vienna", "Vienna");
  await expect(page.getByRole("heading", { name: "233,102 records" })).toBeVisible();
  await page.getByRole("list", { name: "Tree records" }).getByRole("button").first().click();
  await expect(details).toBeVisible();
  await page.goBack();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "71,634 records" })).toBeFocused();
  expect(await focusedTag(page)).not.toBe("body#");
});
