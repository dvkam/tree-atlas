import { expect, test } from "@playwright/test";

// These landmarks are publisher IDs and positions, independent of the atlas manifest.
// CI imports a small API subset and serves other cities via the pinned static fallback.
// With the full database loaded, ATLAS_WORLD=1 also requires a successful API detail.
for (const [city, id, label, position] of [
  ["buenosaires", "26779", "Tipuana tipu", [-58.3785628928503, -34.5949023233017]],
  ["bucaramanga", "1", "Oití", [-73.126546448, 7.145526138]],
  ["cambridge", "10", "Red maple", [-71.11938282352526, 42.383648091587126]],
  ["sanfrancisco", "1", "Monterey Pine", [-122.468983, 37.78661]],
  ["vancouver", "9047", "KWANZAN FLOWERING CHERRY", [-123.09307599981736, 49.26169399873041]],
  ["buenosaires", "28091", "Jacaranda mimosifolia", null],
] as const) {
  test(`${city} opens publisher record ${id} on a phone`, async ({ page }) => {
    await page.route("https://**", (route) => route.abort());
    let apiDetail = false;
    page.on("response", (response) => {
      if (response.url().endsWith("/api/v1/detail") && response.ok()) apiDetail = true;
    });
    await page.goto(`/?city=${city}&tree=${city}%3A${id}`);
    const details = page.getByRole("region", { name: "Selected tree details" });
    await expect(details.getByRole("heading")).toHaveText(label, { timeout: 30000 });
    await expect(details).toContainText("Source ID " + id);
    const tree = await page.evaluate(() => window.treeAtlas?.getState().detail.tree);
    expect(tree).toMatchObject({ dataset: city, sourceId: id, position });
    if (position === null) await expect(details).toContainText("Location not recorded");
    if (process.env["ATLAS_WORLD"] === "1") {
      expect(apiDetail).toBe(true);
      await expect(page.locator(".source-fallback")).toHaveCount(0);
    }
  });
}
