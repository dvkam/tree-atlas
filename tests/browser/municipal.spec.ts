import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("https://**", (route) => route.abort());
});

test("the two Helsinki records at K-49811 keep separate keys and diameter classes", async ({
  page,
}) => {
  await page.goto("/?city=helsinki&q=K-49811");
  const rows = page.getByRole("list", { name: "Tree records" }).getByRole("button");
  const details = page.getByRole("region", { name: "Selected tree details" });
  await expect(rows).toHaveCount(2);
  for (const [name, id, size] of [
    ["OMENAPUU", "35249", "70 cm and above (class)"],
    ["TARHAOMENAPUULAJIKE", "50149", "20–30 cm (class)"],
  ] as const) {
    await rows.filter({ hasText: name }).first().click();
    await expect(details.getByRole("heading")).toHaveText(name);
    await expect(details).toContainText("NÄYTTELIJÄNTIE");
    await expect(details).toContainText("Source ID " + id);
    await expect(details).toContainText("Other records share this tag");
    await expect(details.locator("dd", { hasText: size })).toHaveCount(1);
    await expect(details.locator("dt", { hasText: "Trunk circumference" })).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get("tree")).toBe("helsinki:" + id);
  }
});

test("Nottingham labels a planting pit as a site and flags an extraordinary reported height", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/?city=nottingham&tree=nottingham%3A100723");
  const details = page.getByRole("region", { name: "Selected tree details" });
  await expect(details).toContainText("Potential Planting Pit");
  await expect(details).toContainText("does not confirm a standing live tree");
  await expect(details.locator("dt", { hasText: "Height" })).toHaveCount(0);
  const selected = await page.evaluate(() =>
    window.treeAtlas?.actions.selectTree("nottingham:788109"),
  );
  expect(selected?.ok).toBe(true);
  await expect(details).toContainText("84222 m (suspect source value)");
  await expect(details).toContainText("55 cm (estimated)");
  const diameter = details.locator("dt", { hasText: "Trunk diameter at breast height" });
  expect(await diameter.evaluate((el) => el.clientWidth)).toBeGreaterThanOrEqual(110);
});

test("Copenhagen matches folded district names and keeps the selected UUID on reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/?city=copenhagen&q=norrebro");
  const first = page.getByRole("list", { name: "Tree records" }).getByRole("button").first();
  await expect(first).toContainText("Nørrebro");
  await first.click();
  const details = page.getByRole("region", { name: "Selected tree details" });
  const id = "003a8839-0435-4052-8fb5-01102efa387d";
  await expect(details).toContainText("Source ID " + id);
  expect(new URL(page.url()).searchParams.get("tree")).toBe("copenhagen:" + id);
  await page.reload();
  await expect(details).toContainText("Source ID " + id);
  await expect(details).toContainText("Nørrebro");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
