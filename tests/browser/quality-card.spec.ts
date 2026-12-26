import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
});

test("source notes fetch only this release’s counts on demand and flag large dimensions", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 710 });
  const requested: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/quality-v1/")) requested.push(r.url());
  });
  await page.goto("/?city=vienna&release=vienna-2925984ab1dd6276&tree=vienna%3A831643080");
  const detail = page.getByRole("region", { name: "Selected tree details" });
  await expect(detail).toContainText("6064 cm (suspect source value)");
  expect(requested).toEqual([]);
  await page.evaluate(async () => {
    await window.treeAtlas?.actions.closeDetail();
    await window.treeAtlas?.dispatch({ type: "sourceNotes.set", open: true });
  });
  const region = page.getByRole("region", { name: "Inventory coverage" });
  await expect(region).toBeVisible();
  await expect(region).toContainText("233,102 with a map position");
  await expect(region.getByRole("row", { name: /Girth/u }).getByRole("cell").last()).toHaveText(
    "2",
  );
  expect(await region.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect(requested).toHaveLength(1);
  expect(requested[0]).toContain("quality-v1/vienna-2925984ab1dd6276.json");
});

test("a stale coverage file cannot replace the publisher’s notes or disable search", async ({
  page,
}) => {
  await page.route("**/quality-v1/*", (r) => r.fulfill({ json: { release: "different" } }));
  await page.goto("/?city=porto");
  await page.getByText("Source notes", { exact: true }).click();
  await expect(page.getByText("Coverage counts are unavailable for this version.")).toBeVisible();
  await expect(page.getByText(/Canopy is the Copernicus/u)).toBeVisible();
  const search = page.getByRole("combobox", { name: "Find a tree or place" });
  await search.fill("TILIA");
  await search.press("Enter");
  await expect(page.locator("#results-heading")).toContainText("2,676");
});
