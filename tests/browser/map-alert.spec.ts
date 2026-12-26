import { expect, test } from "@playwright/test";

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [1280, 720],
] as const) {
  test("tile failures leave the map controls usable at " + width + "px", async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.route("https://tile.openstreetmap.org/**", (route) =>
      route.fulfill({ status: 503, body: "" }),
    );
    await page.route("https://mapserver.dataspace.copernicus.eu/**", (route) =>
      route.fulfill({ status: 503, body: "" }),
    );
    await page.goto("/?city=belfast");
    const map = page.getByRole("region", { name: "Tree map" });
    await expect(map.locator(".map-alert")).toBeVisible();
    await map.getByRole("checkbox", { name: /Canopy/u }).check();
    await expect(map.locator(".map-alert")).toContainText(/canopy/iu);
    const overlaps = await map.evaluate((panel) => {
      const alert = panel.querySelector(".map-alert")?.getBoundingClientRect();
      if (!alert) throw new Error("Missing tile error");
      return Array.from(
        panel.querySelectorAll(
          ".leaflet-control-zoom a, .extent-button, .area-button, .map-key label, .leaflet-control-attribution",
        ),
      )
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return (
            r.left < alert.right &&
            r.right > alert.left &&
            r.top < alert.bottom &&
            r.bottom > alert.top
          );
        })
        .map((el) => el.getAttribute("aria-label") ?? el.textContent);
    });
    expect(overlaps).toEqual([]);
    const zoom = await page.evaluate(() => window.treeAtlas?.getState().map.zoom);
    await map.getByRole("button", { name: "Zoom out" }).click();
    await expect
      .poll(() => page.evaluate(() => window.treeAtlas?.getState().map.zoom))
      .toBe((zoom ?? 0) - 1);
    await map.getByRole("button", { name: "Show all records" }).click();
    await expect(page.getByRole("heading", { name: "56,521 records" })).toBeVisible();
  });
}
