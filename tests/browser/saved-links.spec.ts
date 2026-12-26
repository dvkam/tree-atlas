import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { manifestSchema } from "../../src/domain.ts";
import { chooseInventory } from "./location.ts";

let errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

const param = (page: Page, key: string) => new URL(page.url()).searchParams.get(key);
const list = (page: Page) => page.getByRole("list", { name: "Tree records" });

test("an unknown city names the value and offers the inventory picker", async ({ page }) => {
  await page.goto("/?city=notacity&q=Tilia");
  const notice = page.getByRole("heading", { name: "We could not open the inventory “notacity”" });
  await expect(notice).toBeVisible();
  await expect(page.getByText("Your search “Tilia” is kept.", { exact: false })).toBeVisible();
  await expect(list(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /records$/u })).toHaveCount(0);
  await chooseInventory(page, "porto", "Porto");
  await expect(page.getByRole("heading", { name: "2,676 records" })).toBeFocused();
  expect(param(page, "city")).toBe("porto");
  expect(param(page, "q")).toBe("Tilia");
  // Back removes the focused row; focus goes to the restored notice, not the page.
  await list(page).getByRole("button").first().focus();
  await page.goBack();
  await expect(notice).toBeVisible();
  await expect(notice).toBeFocused();
  expect(param(page, "city")).toBe("notacity");
  await page.goForward();
  await expect(page.getByRole("heading", { name: "2,676 records" })).toBeVisible();
});

for (const moveFocus of [false, true])
  test(
    moveFocus
      ? "a delayed archive respects a new focus choice"
      : "focus waits for the saved release when recovery needs another download",
    async ({ page }) => {
      const release = "porto-ac49bc8ef867a843";
      await page.clock.install();
      const loading = Promise.withResolvers<void>();
      await page.route(`**/${release}/dataset.json`, async (route) => {
        await loading.promise;
        await route.continue();
      });
      const project = page.getByRole("link", { name: /About this project/u });
      try {
        await page.goto(`/?city=prto&release=${release}`);
        await chooseInventory(page, "porto", "Porto");
        await expect(
          page.getByRole("heading", { name: "Opening the saved release" }),
        ).toBeVisible();
        if (moveFocus) await project.focus();
        // A slow archive may take longer than the old ten-second focus deadline.
        await page.clock.fastForward(15_000);
      } finally {
        loading.resolve();
      }
      const saved = page.getByRole("heading", { name: "You are viewing a saved release" });
      await expect(saved).toBeVisible();
      await expect(moveFocus ? project : saved).toBeFocused();
    },
  );

test("a differently cased city opens that inventory and corrects the link", async ({ page }) => {
  await page.goto("/?city=PORTO");
  await expect(page.getByRole("heading", { name: "71,634 records" })).toBeVisible();
  await expect.poll(() => param(page, "city")).toBe("porto");
});

test("a malformed release is explicit and opens the current release on request", async ({
  page,
}) => {
  await page.goto("/?city=porto&release=bad!!release&q=Tilia");
  const notice = page.getByRole("heading", { name: "This saved release link is malformed" });
  await expect(notice).toBeVisible();
  await expect(
    page.getByText("“bad!!release” is not a release identifier.", { exact: false }),
  ).toBeVisible();
  await expect(list(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Open the current release" }).press("Enter");
  await expect(page.getByRole("heading", { name: "2,676 records" })).toBeFocused();
  expect(param(page, "release")).toMatch(/^porto-[a-f0-9]{16}$/u);
  expect(param(page, "q")).toBe("Tilia");
  await list(page).getByRole("button").first().focus();
  await page.goBack();
  await expect(notice).toBeVisible();
  await expect(notice).toBeFocused();
});

test("leaving an archived release focuses its replacement on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/?city=porto&release=porto-ac49bc8ef867a843");
  await expect(page.locator("#results-heading")).toHaveText("2,328 records");
  await page.getByRole("button", { name: "Open full inventory" }).press("Space");
  const heading = page.getByRole("heading", { name: "71,634 records" });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
});

test("a release the host answers with its page is reported as unpublished", async ({ page }) => {
  await page.goto("/?city=vienna&release=vienna-0000000000000000");
  await expect(
    page.getByRole("heading", { name: "This saved release is unavailable" }),
  ).toBeVisible();
  await expect(
    page.getByText("It is not published in this atlas.", { exact: false }),
  ).toBeVisible();
  await expect(page.getByText(/not valid JSON/u)).toHaveCount(0);
});

test("a record from another inventory can be opened there or cleared", async ({ page }) => {
  await page.goto("/?city=porto&q=Tilia&tree=vienna%3A831570994");
  const notice = page.getByRole("heading", { name: "This record belongs to Vienna" });
  await expect(notice).toBeVisible();
  await expect(page.getByRole("heading", { name: "2,676 records" })).toBeVisible();
  await expect(page.getByText("Loading selected tree details…")).toHaveCount(0);
  await page.getByRole("button", { name: "Clear selection" }).click();
  await expect(notice).toHaveCount(0);
  expect(param(page, "tree")).toBeNull();
  expect(param(page, "q")).toBe("Tilia");
  await expect(page.locator("#results-heading")).toBeFocused();
  // The list stays when Back restores the notice, so a focused row keeps focus.
  const row = list(page).getByRole("button").first();
  await row.focus();
  await page.goBack();
  await expect(notice).toBeVisible();
  await expect(row).toBeFocused();
  expect(param(page, "tree")).toBe("vienna:831570994");
  await page.getByRole("button", { name: "Open it in Vienna" }).click();
  await expect(page.getByRole("region", { name: "Selected tree details" })).toBeVisible();
  expect(param(page, "city")).toBe("vienna");
  expect(param(page, "tree")).toBe("vienna:831570994");
});

test("a record missing from the release can be cleared", async ({ page }) => {
  await page.goto("/?city=porto&q=Tilia&tree=porto%3A999999999");
  const notice = page.getByRole("heading", { name: "Record not found in this release" });
  await expect(notice).toBeVisible();
  await page.getByRole("button", { name: "Clear selection" }).click();
  await expect(notice).toHaveCount(0);
  expect(param(page, "tree")).toBeNull();
  expect(param(page, "q")).toBe("Tilia");
});

test("an unreadable record or area is explained and can be cleared", async ({ page }) => {
  await page.goto("/?city=porto&q=Tilia&tree=123&area=1,2,3");
  const record = page.getByRole("heading", { name: "The record in this link could not be read" });
  const area = page.getByRole("heading", { name: "The map area in this link could not be read" });
  await expect(record).toBeVisible();
  await expect(area).toBeVisible();
  await expect(page.getByRole("heading", { name: "2,676 records" })).toBeVisible();
  await page.getByRole("button", { name: "Clear area" }).click();
  // Any navigation writes only values the screen uses.
  await expect(area).toHaveCount(0);
  await expect(record).toHaveCount(0);
  expect(param(page, "area")).toBeNull();
  expect(param(page, "tree")).toBeNull();
  expect(param(page, "q")).toBe("Tilia");
});

test("an area outside the inventory offers to clear it", async ({ page }) => {
  await page.goto("/?city=porto&area=0,0,1,1");
  await expect(
    page.getByRole("heading", { name: "Outside this inventory’s extent" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Clear area" }).click();
  await expect(page.getByRole("heading", { name: "71,634 records" })).toBeVisible();
  expect(param(page, "area")).toBeNull();
});

// Present in the saved Rotterdam release, absent from the current one.
const savedRelease = "rotterdam-c7e7373fa32c6b81";
const savedTree = "rotterdam:ms:obs_bmn_alg:row:199296";

test("recovering a misspelt city keeps the saved release of the selected record", async ({
  page,
}) => {
  const link = `/?city=roterdam&release=${savedRelease}&tree=${encodeURIComponent(savedTree)}`;
  await page.goto(link);
  await page.getByRole("button", { name: "Open Rotterdam" }).click();
  await expect(page.getByRole("region", { name: "Selected tree details" })).toBeVisible();
  await expect(page.getByText("You are viewing a saved release")).toBeVisible();
  expect(param(page, "release")).toBe(savedRelease);
  expect(param(page, "tree")).toBe(savedTree);
  // Choosing the record's inventory in the picker keeps the release as well.
  await page.goto(link);
  await chooseInventory(page, "rotterdam", "Rotterdam");
  await expect(page.getByRole("region", { name: "Selected tree details" })).toBeVisible();
  expect(param(page, "release")).toBe(savedRelease);
  // Another inventory starts from its current release without the record.
  await page.goto(link);
  await chooseInventory(page, "porto", "Porto");
  await expect(page.getByRole("heading", { name: "71,634 records" })).toBeVisible();
  expect(param(page, "release")).not.toBe(savedRelease);
  await expect(page.getByText("You are viewing a saved release")).toHaveCount(0);
  expect(param(page, "tree")).toBeNull();
});

test("a saved release of another inventory can be opened with its record", async ({ page }) => {
  await page.goto(`/?city=porto&release=${savedRelease}&tree=${encodeURIComponent(savedTree)}`);
  await expect(
    page.getByRole("heading", { name: "This saved release is unavailable" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Open it in Rotterdam" }).click();
  await expect(page.getByRole("region", { name: "Selected tree details" })).toBeVisible();
  expect(param(page, "city")).toBe("rotterdam");
  expect(param(page, "release")).toBe(savedRelease);
});

test("an omitted registered city can still reopen its pinned tree but never a substitute", async ({
  page,
}) => {
  await page.goto("/?city=nottingham");
  await list(page).getByRole("button").first().click();
  await expect(page.locator(".tree-detail")).toBeVisible();
  const url = page.url();
  const key = param(page, "tree");
  expect(key).toMatch(/^nottingham:/u);
  const release = param(page, "release");
  expect(release).toMatch(/^nottingham-/u);
  await page.route("**/data/manifest.json", async (route) => {
    const response = await route.fetch();
    const manifest = manifestSchema.parse(await response.json());
    manifest.datasets = manifest.datasets.filter((d) => d.id !== "nottingham");
    await route.fulfill({ json: manifest });
  });
  await page.reload();
  await expect(page.getByText(/Nottingham is missing from the current catalogue/u)).toBeVisible();
  await expect(page.locator(".tree-detail")).toBeVisible();
  await expect(page.getByRole("button", { name: "Open full inventory" })).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => window.treeAtlas?.getState().detail.tree?.sourceId))
    .toBe(key?.slice("nottingham:".length));
  expect(page.url()).toBe(url);
  expect(await page.evaluate(() => window.treeAtlas?.getState().archivedRelease)).toBe(true);
  await page.goto("/?city=nottingham");
  await expect(page.getByText("This inventory is unavailable")).toBeVisible();
  await page.goto("/?city=nottingham&release=porto-ac49bc8ef867a843");
  await expect(page.getByText("This inventory is unavailable")).toBeVisible();
  await expect(page.locator(".tree-detail")).toHaveCount(0);
});
