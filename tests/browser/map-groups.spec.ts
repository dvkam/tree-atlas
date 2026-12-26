import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { settle } from "./map-settle.ts";

// Two Vienna records share one published position; neighbours lie in the same view.
// The group around them also holds records less than a badge radius away.
const spot = [16.30187795, 48.23942433] as const;
const shared = ["vienna:831578396", "vienna:831601911"];
const area = [spot[0] - 0.0004, spot[1] - 0.0003, spot[0] + 0.0004, spot[1] + 0.0003].join(",");

let errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

const heading = (page: Page) => page.locator("#results-heading");
const rows = (page: Page) => page.getByRole("list", { name: "Tree records" }).getByRole("button");

test("Enter and Space list the records in a focused group", async ({ page }) => {
  await page.goto(`/?city=vienna&area=${area}`);
  const map = page.getByRole("region", { name: "Tree map" });
  await expect(map).toHaveAttribute("data-filter-ready", "true");
  const badge = map.getByRole("button", { name: /records too close to separate/u }).first();
  for (const key of ["Enter", "Space"]) {
    await badge.focus();
    await page.keyboard.press(key);
    await expect(heading(page)).toHaveText(/records at this map spot/u);
    await expect(heading(page)).toBeFocused();
    await page.getByRole("button", { name: "Show all results" }).press("Enter");
    await expect(heading(page)).toHaveText(/^\d+ records$/u);
  }
});

test("keyboard zoom works on map badges and controls, keeping focus on the map", async ({
  page,
}) => {
  await page.goto("/?city=porto");
  const map = page.getByRole("region", { name: "Tree map" });
  await expect(map).toHaveAttribute("data-filter-ready", "true");
  await expect(map).toHaveAttribute("aria-busy", "false");
  const zoom = () => page.evaluate(() => window.treeAtlas?.getState().map.zoom ?? 0);
  const start = await zoom();
  const badge = map.getByRole("button", { name: /records; zoom in/u }).first();
  await badge.press("Enter");
  await expect.poll(zoom).toBeGreaterThan(start);
  await settle(page);
  await expect(page.locator(".map")).toBeFocused();
  await expect(page.locator(".map")).toHaveCSS("outline-width", "2px");
  const zoomed = await zoom();
  const out = map.getByRole("button", { name: "Zoom out" });
  await out.press("Space");
  await expect.poll(zoom).toBe(zoomed - 1);
  await expect(out).toBeFocused();
});

test("a group that no zoom separates lists exactly its records and keeps the area", async ({
  page,
}) => {
  await page.goto(`/?city=vienna&area=${area}`);
  const map = page.getByRole("region", { name: "Tree map" });
  await expect(map).toHaveAttribute("data-filter-ready", "true");
  await expect(heading(page)).toHaveText(/^\d+ records$/u);
  const areaTotal = Number((await heading(page).innerText()).replace(/\D/gu, ""));
  expect(areaTotal).toBeGreaterThan(shared.length);
  const groups = page.getByRole("button", { name: /records too close to separate; list them/u });
  await expect(groups.first()).toBeVisible();
  await expect(page.getByRole("button", { name: /zoom in/u })).toHaveCount(0);
  // The shared position is the centre of the fitted area.
  const box = await page.locator(".map").boundingBox();
  if (box === null) throw new Error("The map needs a size.");
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const order = await groups.evaluateAll(
    (elements, point) =>
      elements
        .map((element, index) => {
          const rect = element.getBoundingClientRect();
          return {
            index,
            distance: Math.hypot(
              rect.x + rect.width / 2 - point.x,
              rect.y + rect.height / 2 - point.y,
            ),
          };
        })
        .toSorted((a, b) => a.distance - b.distance)
        .map((item) => item.index),
    centre,
  );
  // Each group lists exactly its own records; one of the groups nearest the centre holds the pair.
  let count = 0;
  for (const index of order) {
    const badge = groups.nth(index);
    count = Number((await badge.getAttribute("aria-label"))?.replace(/\D/gu, ""));
    expect(count).toBeLessThan(areaTotal);
    await badge.click();
    await expect(heading(page)).toHaveText(`${count} records at this map spot`);
    await expect(heading(page)).toBeFocused();
    const listed = await rows(page).evaluateAll((items) => items.map((item) => item.id));
    expect(listed).toHaveLength(Math.min(count, 30));
    if (shared.every((id) => listed.includes(`record-${id}`))) break;
    count = 0;
    await page.getByRole("button", { name: "Show all results" }).click();
    await expect(heading(page)).toHaveText(`${areaTotal} records`);
  }
  expect(count).toBeGreaterThanOrEqual(shared.length);
  expect(new URL(page.url()).searchParams.get("area")).toBe(area);
  if (count <= 30)
    await expect(page.getByRole("navigation", { name: "Results pages" })).toHaveCount(0);
  await rows(page).first().click();
  await expect(page.getByRole("region", { name: "Selected tree details" })).toBeVisible();
  await page.getByRole("button", { name: "Close tree details" }).click();
  await page.getByRole("button", { name: "Show all results" }).click();
  await expect(heading(page)).toHaveText(`${areaTotal} records`);
  await expect(heading(page)).toBeFocused();
});

/**
 * Leaflet wraps drags and arrow keys back into the world (worldCopyJump), but zooming in
 * around a point on a neighbouring copy, or above the pole, leaves the world entirely.
 */
async function zoomBeyondTheWorld(page: Page, edge: "west" | "north") {
  const map = page.locator(".map");
  const box = await map.boundingBox();
  if (box === null) throw new Error("The map needs a size.");
  const zoomOut = page.getByRole("button", { name: "Zoom out" });
  while ((await zoomOut.getAttribute("aria-disabled")) !== "true") {
    await zoomOut.click();
    await settle(page);
  }
  const point =
    edge === "west"
      ? { x: box.x + 30, y: box.y + box.height / 2 }
      : { x: box.x + box.width * 0.8, y: box.y + 30 };
  for (let i = 0; i < 5; i++) {
    await page.mouse.dblclick(point.x, point.y);
    await settle(page);
  }
  await expect(page.getByRole("region", { name: "Tree map" })).toHaveAttribute(
    "aria-busy",
    "false",
  );
}

for (const edge of ["west", "north"] as const)
  test(`a view beyond the ${edge === "west" ? "antimeridian" : "north pole"} keeps search working`, async ({
    page,
  }) => {
    await page.goto("/?city=porto");
    await expect(page.getByRole("heading", { name: "71,634 records" })).toBeVisible();
    await zoomBeyondTheWorld(page, edge);
    await expect(page.getByRole("heading", { name: "71,634 records" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "The search could not complete" })).toHaveCount(
      0,
    );
    await expect(page.getByRole("region", { name: "Tree map" })).toHaveAttribute(
      "data-marker-count",
      "0",
    );
    await page.getByRole("button", { name: "Search this area" }).click();
    await expect(page.getByRole("heading", { name: "The search could not complete" })).toHaveCount(
      0,
    );
    await expect(
      page
        .getByRole("heading", { name: "Outside this inventory’s extent" })
        .or(page.getByText("Move the map back over the world to search an area.")),
    ).toBeVisible();
  });
