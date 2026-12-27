import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

// A published Vienna tree with no other record within 300 m.
const tree = { id: "vienna:831571077", lon: 16.39052377, lat: 48.30388348 };
const area = [tree.lon - 0.0003, tree.lat - 0.0002, tree.lon + 0.0003, tree.lat + 0.0002].join(",");

test.beforeEach(async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
});

async function openMap(page: Page) {
  await page.goto(`/?city=vienna&area=${area}`);
  const map = page.getByRole("region", { name: "Tree map" });
  await expect(map).toHaveAttribute("data-filter-ready", "true");
  await expect(map).toHaveAttribute("data-marker-count", "1");
}
/** The fitted area is centred on the tree. */
async function centre(page: Page) {
  const box = await page.locator(".map").boundingBox();
  if (box === null) throw new Error("The map needs a size.");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
async function settled(page: Page) {
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0))),
      ),
  );
}
const details = (page: Page) => page.getByRole("region", { name: "Selected tree details" });
const selected = (page: Page) => new URL(page.url()).searchParams.get("tree");

test.describe("touch", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("a tap within 22 px of a tree dot opens it", async ({ page }) => {
    await openMap(page);
    for (const offset of [0, 12, 21]) {
      const point = await centre(page);
      await page.touchscreen.tap(point.x + offset, point.y);
      await expect(details(page)).toBeVisible();
      expect(selected(page)).toBe(tree.id);
      await page.getByRole("button", { name: "Close tree details" }).click();
      await expect(details(page)).toHaveCount(0);
      // Focus returns to the map, which scrolls back into view.
      await expect
        .poll(() =>
          page.evaluate(() => {
            const map = document.querySelector(".map");
            const active = document.activeElement;
            const top = Math.round(map?.getBoundingClientRect().top ?? -1);
            return `${active === map ? "map" : `${active?.tagName}.${active?.className}`} top ${top >= 0 ? "visible" : top}`;
          }),
        )
        .toBe("map top visible");
      // Leaflet reads two taps on the map within 200 ms as a double tap (zoom); a person is slower.
      await page.waitForTimeout(250);
    }
    const point = await centre(page);
    await page.touchscreen.tap(point.x + 30, point.y);
    await settled(page);
    expect(selected(page)).toBeNull();
  });
});

test("a mouse click within 6 px opens a dot, shows its name and draws the selection on top", async ({
  page,
}) => {
  await openMap(page);
  let point = await centre(page);
  await page.mouse.click(point.x + 9, point.y);
  await settled(page);
  expect(selected(page)).toBeNull();
  await page.mouse.move(point.x + 3, point.y + 2);
  await expect(page.locator(".tree-tooltip")).toBeVisible();
  point = await centre(page);
  await page.mouse.click(point.x + 5, point.y);
  await expect(details(page)).toBeVisible();
  expect(selected(page)).toBe(tree.id);
  const panes = await page.evaluate(() => {
    const zIndex = (name: string) =>
      Number(
        getComputedStyle(document.querySelector(`.leaflet-${name}-pane`) ?? document.body).zIndex,
      );
    return {
      selection: zIndex("selection"),
      markers: zIndex("marker"),
      drawn: document.querySelector(".leaflet-selection-pane canvas") !== null,
    };
  });
  expect(panes.selection).toBeGreaterThan(panes.markers);
  expect(panes.drawn).toBe(true);
  // Closing a record opened from the map returns focus to the map with a visible ring.
  await page.getByRole("button", { name: "Close tree details" }).click();
  const map = page.locator(".map");
  await expect(map).toBeFocused();
  await expect(map).toHaveCSS("outline-style", "solid");
});

test("the API and pointer show the same tree tooltip without opening a record", async ({
  page,
}) => {
  await openMap(page);
  const tooltip = page.locator(".tree-tooltip");
  const point = await centre(page);
  await page.mouse.move(point.x, point.y);
  await expect(tooltip).toBeVisible();
  const name = await tooltip.innerText();
  expect(await page.evaluate(() => window.treeAtlas?.getState().map.hoveredTreeKey)).toBe(tree.id);
  await page.mouse.move(1, 1);
  await expect(tooltip).toHaveCount(0);
  await page.evaluate(async (id) => {
    await window.treeAtlas?.actions.hoverTree(id);
  }, tree.id);
  await expect(tooltip).toHaveText(name);
  await page.evaluate(async () => {
    await window.treeAtlas?.actions.hoverTree(null);
  });
  await expect(tooltip).toHaveCount(0);
  expect(selected(page)).toBeNull();
});

test("the map clears a hover when a pointer leaves during a redraw or is cancelled", async ({
  page,
}) => {
  await openMap(page);
  const target = page.locator(".map");
  for (const event of ["pointerleave", "pointercancel"]) {
    await page.evaluate(async (id) => window.treeAtlas?.actions.hoverTree(id), tree.id);
    await expect(page.locator(".tree-tooltip")).toBeVisible();
    await target.dispatchEvent(event);
    await expect(page.locator(".tree-tooltip")).toHaveCount(0);
    expect(await page.evaluate(() => window.treeAtlas?.getState().map.hoveredTreeKey)).toBeNull();
  }
});
