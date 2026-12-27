import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { manifestSchema } from "../../src/domain.ts";

/** Records represented on the map: badge counts plus single dots. */
function mappedRecords(page: Page) {
  return page.evaluate(() => {
    const panel = document.querySelector(".map-panel");
    const badges = [...document.querySelectorAll(".inventory-cluster")];
    // The accessible name also contains a rounded display value (e.g. 1.2K).
    // Only the exact, unabbreviated count in the tooltip contributes to the total.
    const inBadges = badges.reduce(
      (sum, badge) =>
        sum +
        Number(
          badge
            .getAttribute("title")
            ?.match(/^([0-9,]+) records/u)?.[1]
            ?.replaceAll(",", ""),
        ),
      0,
    );
    return inBadges + Number(panel?.getAttribute("data-marker-count") ?? 0) - badges.length;
  });
}

test("Show all records fits the map to every published Belfast record", async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
  const manifest = manifestSchema.parse(
    await (await page.request.get("/data/manifest.json")).json(),
  );
  const belfast = manifest.datasets.find((item) => item.id === "belfast");
  if (belfast?.viewBounds === undefined) throw new Error("Belfast needs an opening view.");
  const located = belfast.locatedCount ?? belfast.count;
  await page.goto("/?city=belfast");
  const map = page.getByRole("region", { name: "Tree map" });
  await expect(map).toHaveAttribute("data-filter-ready", "true");
  await expect(map).toHaveAttribute("aria-busy", "false");
  // The opening view frames the city; records beyond it are not on the map yet.
  expect(await mappedRecords(page)).toBeLessThan(located);
  await page.getByRole("button", { name: "Show all records" }).click();
  await expect.poll(() => mappedRecords(page)).toBe(located);
  // Inventories without a separate opening view already show their whole extent.
  await page.goto("/?city=porto");
  await expect(page.getByRole("heading", { name: "71,634 records" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Show all records" })).toHaveCount(0);
});
