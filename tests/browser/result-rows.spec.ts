import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
});

test("rows name each value once and a single page has no pagination", async ({ page }) => {
  await page.goto("/?city=amsterdam&q=3869075");
  await expect(page.getByRole("heading", { name: "1 record", exact: true })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Results pages" })).toHaveCount(0);
  await page.goto("/?city=amsterdam&q=Gazon");
  const rows = page.getByRole("list", { name: "Tree records" }).getByRole("button");
  await expect(rows.first()).toBeVisible();
  const lines = await rows.evaluateAll((buttons) =>
    buttons.map((button) =>
      [...button.querySelectorAll("strong, small")].map((line) => line.textContent ?? ""),
    ),
  );
  expect(lines.length).toBeGreaterThan(0);
  for (const row of lines) expect(new Set(row).size).toBe(row.length);
  expect(lines.some((row) => row[0] === "Unidentified tree")).toBe(true);
  await expect(page.getByRole("navigation", { name: "Results pages" })).toBeVisible();
});
