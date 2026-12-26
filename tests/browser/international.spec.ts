import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("https://**", (route) => route.abort());
  await page.setViewportSize({ width: 320, height: 680 });
});

for (const [city, id, label, longitude, latitude] of [
  ["riga", "1", "Priede melnā", 24.15032236466144, 56.981837950856516],
  ["boston", "10", "Sweetgum, Common", -71.0401535, 42.3657608],
  ["quebec", "10000", "chêne rouge", -71.30738583539976, 46.81531716386265],
  ["tokyo", "000001", "アオギリ", 139.745072, 35.623868],
  ["wuhan", "42011600200", "朴树", 114.3129649, 30.98649723],
] as const)
  test(`${city} shows its original name and coordinates on a narrow phone`, async ({ page }) => {
    await page.goto(`/?city=${city}&tree=${city}%3A${id}`);
    const details = page.getByRole("region", { name: "Selected tree details" });
    await expect(details.getByRole("heading")).toHaveText(label);
    await expect(details).toContainText("Source ID " + id);
    await expect
      .poll(() => page.evaluate(() => window.treeAtlas?.getState().detail.tree?.position))
      .toEqual([longitude, latitude]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
  });

test("Tokyo search preserves voicing through IME composition and halfwidth input", async ({
  page,
}) => {
  await page.goto("/?city=tokyo");
  const field = page.getByRole("combobox", { name: "Find a tree or place" });
  await expect(page.locator("#results-heading")).toContainText("144,183");
  await field.fill("ｱｵｷﾞﾘ");
  await field.dispatchEvent("keydown", { key: "Enter", code: "Enter", isComposing: true });
  await expect(page).not.toHaveURL(/q=/u);
  await field.press("Enter");
  await expect(page.locator("#results-heading")).toContainText("2,022");
  await field.fill("アオキリ");
  await field.press("Enter");
  await expect
    .poll(() => page.evaluate(() => window.treeAtlas?.getState().results.total))
    .toEqual(0);
  await expect(page.locator(".tree-list button")).toHaveCount(0);
});

test("the Wuhan research sample keeps conflicting positions off the map", async ({ page }) => {
  await page.goto("/?city=wuhan&tree=wuhan%3A42011100001");
  const panel = page.locator(".tree-detail");
  await expect(panel).toContainText("withheld");
  await expect
    .poll(() => page.evaluate(() => window.treeAtlas?.getState().detail.tree?.position))
    .toBeNull();
  await expect(page.locator("#results-heading")).toContainText("30");
});
