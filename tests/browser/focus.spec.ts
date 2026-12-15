import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
});

const field = (page: Page) => page.getByRole("combobox", { name: "Find a tree or place" });
const rows = (page: Page) => page.getByRole("list", { name: "Tree records" }).getByRole("button");
async function inViewport(page: Page, selector: string) {
  return page.evaluate((query) => {
    const rect = document.activeElement?.matches(query)
      ? document.activeElement.getBoundingClientRect()
      : null;
    return rect !== null && rect.top >= 0 && rect.top < innerHeight;
  }, selector);
}

test("focus stays on the control used or moves to the results that replaced it", async ({
  page,
}) => {
  await page.goto("/?city=porto");
  await expect(page.getByRole("heading", { name: "71,634 records" })).toBeVisible();
  await field(page).fill("Tilia");
  await field(page).press("Enter");
  await expect(page.getByRole("heading", { name: "2,676 records" })).toBeVisible();
  await expect(field(page)).toBeFocused();

  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByRole("heading", { name: "71,634 records" })).toBeFocused();

  const picker = page.getByRole("combobox", { name: "Inventory location" });
  await picker.focus();
  await picker.selectOption("geneva");
  await expect(page.getByRole("heading", { name: "240,827 records" })).toBeVisible();
  await expect(picker).toBeFocused();

  await field(page).fill("Porto");
  await expect(page.getByRole("option", { name: /Porto.*Inventory/u })).toBeVisible();
  await field(page).press("ArrowDown");
  await field(page).press("Enter");
  await expect(page.getByRole("heading", { name: "71,634 records" })).toBeVisible();
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue("");

  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Results pages" })).toContainText("31–60");
  await expect(rows(page).first()).toBeFocused();
  expect(await inViewport(page, ".tree-list button")).toBe(true);
  await page.getByRole("button", { name: "Previous", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Results pages" })).toContainText("1–30");
  await expect(rows(page).first()).toBeFocused();

  await rows(page).nth(3).click();
  await page.getByRole("button", { name: "Close tree details" }).click();
  await expect(rows(page).nth(3)).toBeFocused();
  expect(await inViewport(page, ".tree-list button")).toBe(true);
});

test.describe("touch screen", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("a submitted search moves focus to the results so the keyboard closes", async ({ page }) => {
    await page.goto("/?city=porto");
    await expect(page.getByRole("heading", { name: "71,634 records" })).toBeVisible();
    await field(page).fill("Tilia");
    await field(page).press("Enter");
    const heading = page.getByRole("heading", { name: "2,676 records" });
    await expect(heading).toBeFocused();
    expect(await inViewport(page, "#results-heading")).toBe(true);
  });
});
