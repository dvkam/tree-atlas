import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

let errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

const map = (page: Page) => page.getByRole("region", { name: "Tree map" });
const sidebar = (page: Page) =>
  page.getByRole("complementary", { name: "Search and tree records" });
function gate() {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}

test("search finishes while the early map download stalls", async ({ page }) => {
  const held = gate();
  let requested = false;
  await page.route("**/map.bin", async (route) => {
    requested = true;
    await held.opened;
    await route.abort().catch(() => undefined);
  });
  try {
    await page.goto("/?city=porto&q=Tilia");
    await expect.poll(() => requested).toBe(true);
    await expect(page.getByRole("heading", { name: "2,676 records" })).toBeVisible();
    await expect(
      page.getByRole("list", { name: "Tree records" }).getByRole("listitem"),
    ).toHaveCount(30);
    // The exact index draws the map once the preview is not available.
    await expect(map(page)).toHaveAttribute("data-filter-ready", "true");
    await expect
      .poll(async () => Number(await map(page).getAttribute("data-marker-count")))
      .toBeGreaterThan(0);
    const field = page.getByRole("combobox", { name: "Find a tree or place" });
    await field.fill("Quercus");
    await field.press("Enter");
    await expect(page.getByText("Across this published inventory · “Quercus”")).toBeVisible();
    await expect(page.getByRole("heading", { name: /^[\d,]+ records$/u })).toBeVisible();
  } finally {
    held.open();
  }
});

test("a late early map does not replace exact search results", async ({ page }) => {
  const held = gate();
  await page.route("**/map.bin", async (route) => {
    await held.opened;
    await route.continue().catch(() => undefined);
  });
  try {
    await page.goto("/?city=porto&q=Tilia");
    await expect(page.getByRole("heading", { name: "2,676 records" })).toBeVisible();
    await expect(map(page)).toHaveAttribute("data-filter-ready", "true");
    const markers = await map(page).getAttribute("data-marker-count");
    held.open();
    await expect(map(page)).toHaveAttribute("aria-busy", "false");
    await expect(map(page)).toHaveAttribute("data-filter-ready", "true");
    await expect(map(page)).toHaveAttribute("data-marker-count", markers ?? "");
    await expect(page.getByRole("heading", { name: "Early map data could not load" })).toHaveCount(
      0,
    );
  } finally {
    held.open();
  }
});

test("a failed early map is reported and retried inside the map region", async ({ page }) => {
  const index = gate();
  let failMap = true;
  await page.route("**/map.bin", async (route) => {
    if (failMap) await route.fulfill({ status: 503, body: "Unavailable" });
    else await route.continue();
  });
  await page.route(/\/porto-[^/]+\/(?:index|text)\.bin$/u, async (route) => {
    await index.opened;
    await route.continue().catch(() => undefined);
  });
  try {
    await page.goto("/?city=porto");
    const notice = map(page).getByRole("heading", { name: "Early map data could not load" });
    await expect(notice).toBeVisible();
    await expect(
      sidebar(page).getByRole("heading", { name: "Early map data could not load" }),
    ).toHaveCount(0);
    await expect(page.getByRole("combobox", { name: "Find a tree or place" })).toBeEditable();
    failMap = false;
    await map(page).getByRole("button", { name: "Try again" }).click();
    await expect(notice).toHaveCount(0);
    await expect
      .poll(async () => Number(await map(page).getAttribute("data-marker-count")))
      .toBeGreaterThan(0);
    index.open();
    await expect(page.getByRole("heading", { name: "71,634 records" })).toBeVisible();
  } finally {
    index.open();
  }
});

test("a rejected map chunk leaves search usable and can be retried", async ({ page }) => {
  let reject = true;
  await page.route(/\/assets\/map-[^/]+\.js$/u, async (route) => {
    if (reject) await route.abort();
    else await route.continue();
  });
  await page.goto("/?city=porto");
  await expect(map(page).getByRole("heading", { name: "The map could not load" })).toBeVisible();
  const field = page.getByRole("combobox", { name: "Find a tree or place" });
  await field.fill("Tilia");
  await field.press("Enter");
  await expect(page.getByRole("heading", { name: "2,676 records" })).toBeVisible();
  await page.getByRole("list", { name: "Tree records" }).getByRole("button").first().click();
  await expect(page.getByRole("region", { name: "Selected tree details" })).toBeVisible();
  reject = false;
  await map(page).getByRole("button", { name: "Try again" }).click();
  await expect(page.locator(".leaflet-container")).toBeVisible();
  await expect
    .poll(async () => Number(await map(page).getAttribute("data-marker-count")))
    .toBeGreaterThan(0);
});
