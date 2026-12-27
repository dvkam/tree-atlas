import { expect, test } from "@playwright/test";
test("zoom and area controls leave the map available on a narrow phone", async ({ page }) => {
  await page.route("https://**", (route) => route.abort());
  await page.setViewportSize({ width: 320, height: 690 });
  await page.goto("/?city=dunlaoghaire");
  const map = page.getByRole("region", { name: "Tree map" });
  await expect(map.locator(".inventory-cluster").first()).toBeVisible({ timeout: 30000 });
  const issues = await map.evaluate((panel) => {
    const surface = panel.querySelector(".map")?.getBoundingClientRect();
    if (!surface) throw new Error("Missing map");
    return [
      ...panel.querySelectorAll(
        ".leaflet-control-zoom a, .map-actions button, .cluster-hint, .map-key",
      ),
    ]
      .filter((n) => {
        const r = n.getBoundingClientRect();
        return r.bottom > surface.top && r.top < surface.bottom;
      })
      .map((n) => n.className);
  });
  expect(issues).toEqual([]);
  const zoom = map.getByRole("button", { name: "Zoom in", exact: true });
  await zoom.focus();
  const prior = await page.evaluate(() => window.treeAtlas?.getState().map.zoom);
  await zoom.press("Space");
  await expect
    .poll(() => page.evaluate(() => window.treeAtlas?.getState().map.zoom))
    .toBe((prior ?? 0) + 1);
  await page.setViewportSize({ width: 960, height: 740 });
  await expect(map.locator(".leaflet-top .leaflet-control-zoom")).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(map.locator(".zoom-dock .leaflet-control-zoom")).toHaveCount(1);
});
test("marker labels include the count displayed on the map", async ({ page }) => {
  await page.route("https://**", (route) => route.abort());
  await page.goto("/?city=london");
  const markers = page.locator(".inventory-cluster");
  await expect(markers.first()).toBeVisible({ timeout: 30000 });
  expect(
    await markers.evaluateAll((elements) =>
      elements.every((el) => el.getAttribute("aria-label")?.startsWith(el.textContent)),
    ),
  ).toBe(true);
});
