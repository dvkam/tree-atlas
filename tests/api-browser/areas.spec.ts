import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 320, height: 640 } });
test.beforeEach(async ({ page }) => {
  await page.route("https://**", (route) => route.abort());
});

test("County community shortcuts use the same search and reset on a jurisdiction change", async ({
  page,
}) => {
  await page.goto("/?city=lacounty");
  const community = page.getByRole("combobox", { name: "Filter by community" });
  await expect(community).toBeEnabled();
  const names = await community.locator("option:enabled").allTextContents();
  expect(names).toHaveLength(117);
  await expect
    .poll(() => page.evaluate(() => window.treeAtlas?.getState().communitySearches))
    .toEqual(names);
  for (const control of await page
    .locator("nav select, .community-search select, .location-button")
    .all()) {
    expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
  await expect(page.locator("nav select").first()).toHaveCSS("font-size", "16px");
  await community.selectOption({ label: "ALTADENA" });
  const field = page.getByRole("combobox", { name: "Find a tree or place" });
  await expect(field).toHaveValue("Community: ALTADENA");
  await page.waitForFunction(
    () =>
      window.treeAtlas?.getState().results.items.length === 30 &&
      !window.treeAtlas.getState().results.loading,
  );
  const hits = await page.evaluate(() => window.treeAtlas?.getState().results.total);
  expect(hits).toBe(14325);
  await page.evaluate(async () => {
    await window.treeAtlas?.actions.submitSearch("ACTON");
  });
  await expect(field).toHaveValue("ACTON");
  await page.evaluate(async () => {
    await window.treeAtlas?.actions.submitSearch("Community: ALTADENA");
  });
  await expect
    .poll(() => page.evaluate(() => window.treeAtlas?.getState().results.total))
    .toEqual(hits);
  await page.evaluate(async () => {
    await window.treeAtlas?.actions.submitSearch("Community: WHITTIER");
  });
  await expect
    .poll(() => page.evaluate(() => window.treeAtlas?.getState().results.total))
    .toBe(676);
  await expect(community).toHaveValue("WHITTIER");
  await page.reload();
  await expect(community).toHaveValue("WHITTIER");
  await expect
    .poll(() => page.evaluate(() => window.treeAtlas?.getState().results.total))
    .toBe(676);
  await community.selectOption({ label: "All County records" });
  await expect(field).toHaveValue("");
  await expect
    .poll(() => page.evaluate(() => window.treeAtlas?.getState().results.total))
    .toBe(196623);
  await page.evaluate(async () => {
    await window.treeAtlas?.actions.selectCity("southdublin");
  });
  await expect(community).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => window.treeAtlas?.getState().communitySearches))
    .toEqual([]);
  await expect(page.locator(".area-inventories")).toContainText(
    "Most records have no map position",
  );
  await expect(field).toHaveValue("");
  const partial = page.getByRole("button", { name: /Dún Laoghaire-Rathdown/u });
  await partial.focus();
  await partial.press("Enter");
  await expect(partial).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".area-inventories")).toContainText("Partial county survey");
  await page.goBack();
  await expect(page.locator("#inventory-location")).toHaveValue("southdublin");
  await page.getByRole("combobox", { name: "Country", exact: true }).selectOption("France");
  await expect(page.locator(".area-inventories")).toHaveCount(0);
  await expect(page.locator("#picker-current")).toContainText("South Dublin");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test("enlarged County controls reflow and keep pagination reachable", async ({ page }) => {
  await page.goto("/?city=lacounty");
  const next = page.locator(".pagination").getByRole("button", { name: "Next" });
  await expect(next).toBeEnabled();
  await page.addStyleTag({
    content: `
    html { font-size: 200% !important }
    button, input, select, .picker-value, .small { font-size: 1rem !important }
  `,
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const position = await next.boundingBox();
  if (!position) throw new Error("Missing next-page control");
  expect(position.x + position.width).toBeLessThanOrEqual(320);
  await next.focus();
  await next.press("Enter");
  await expect(page.locator(".pagination").getByRole("button", { name: /Prev/ })).toBeEnabled();
});

test("Berlin source identifiers wrap in narrow results and details", async ({ page }) => {
  await page.goto("/?city=berlin");
  const first = page.locator(".tree-list button").first();
  await expect(first).toContainText("baumbestand:anlagenbaeume:");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await first.click();
  await expect(page.getByRole("button", { name: "Close tree details" }).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
