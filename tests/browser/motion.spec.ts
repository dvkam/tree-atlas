import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

test.use({ reducedMotion: "no-preference" });
test.beforeEach(async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
  await page.goto("/?city=porto");
  await expect(page.getByRole("heading", { name: "71,634 records" })).toBeVisible();
});

const panel = (page: Page) => page.getByRole("region", { name: "Selected tree details" });
const rows = (page: Page) => page.getByRole("list", { name: "Tree records" }).getByRole("button");
const animated = (page: Page) =>
  panel(page).evaluate(
    (element) =>
      element.classList.contains("trigger-reveal") &&
      getComputedStyle(element).animationName === "atlas-reveal",
  );

test("only a pointer opening a closed record panel animates", async ({ page }) => {
  await rows(page).nth(1).click();
  await expect(panel(page)).toBeVisible();
  expect(await animated(page)).toBe(true);
  // Switching to another record while one is open is immediate.
  await rows(page).nth(2).click();
  await expect(panel(page)).toContainText(/Source ID/u);
  await expect(page).toHaveURL(
    new RegExp(encodeURIComponent((await rows(page).nth(2).getAttribute("id"))?.slice(7) ?? "")),
  );
  expect(await animated(page)).toBe(false);
  // Selecting the open record again changes nothing and does not replay the reveal.
  const url = page.url();
  await rows(page).nth(2).click();
  expect(page.url()).toBe(url);
  expect(await animated(page)).toBe(false);
  await expect(panel(page).getByRole("heading", { level: 2 })).toBeFocused();
});

test("keyboard activation opens a record without motion", async ({ page }) => {
  await rows(page).nth(1).focus();
  await page.keyboard.press("Enter");
  await expect(panel(page)).toBeVisible();
  expect(await animated(page)).toBe(false);
});

test("map tooltips do not animate", async ({ page }) => {
  const animation = await page.evaluate(() => {
    const tooltip = document.createElement("div");
    tooltip.className = "leaflet-tooltip tree-tooltip";
    const label = document.createElement("span");
    tooltip.append(label);
    document.body.append(tooltip);
    const name = getComputedStyle(label).animationName;
    tooltip.remove();
    return name;
  });
  expect(animation).toBe("none");
});
