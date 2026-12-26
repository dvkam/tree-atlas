import { readFileSync, readdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { datasetSchema, manifestSchema } from "../../src/domain.ts";

const catalogue = manifestSchema.parse(
  JSON.parse(readFileSync("public/data/manifest.json", "utf8")),
);
const current = new Set(catalogue.datasets.map(({ release }) => release));

// Discover snapshots from the published files. New archives automatically get a journey.
for (const release of readdirSync("public/data/releases").sort()) {
  if (current.has(release)) continue;
  const dataset = datasetSchema.parse(
    JSON.parse(readFileSync(`public/data/releases/${release}/dataset.json`, "utf8")),
  );
  test(`saved records reopen in ${release}`, async ({ page }) => {
    test.setTimeout(120_000);
    const snapshot = expect.configure({ timeout: 45_000 });
    await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const requested = new Set<string>();
    page.on("request", (request) => {
      const match = /\/data\/releases\/([^/]+)\//u.exec(new URL(request.url()).pathname);
      if (match?.[1]) requested.add(match[1]);
    });

    await page.goto(`/?city=${dataset.id}&release=${release}`);
    const notice = page.getByText("You are viewing a saved release");
    await expect(notice).toBeVisible();
    await snapshot(page.locator("#results-heading")).toContainText(
      dataset.count.toLocaleString("en-US"),
    );
    await page.getByRole("list", { name: "Tree records" }).getByRole("button").first().click();
    const details = page.getByRole("region", { name: "Selected tree details" });
    await snapshot(details).toBeVisible();
    const saved = new URL(page.url());
    const key = saved.searchParams.get("tree");
    expect(key?.startsWith(`${dataset.id}:`)).toBe(true);
    expect(saved.searchParams.get("release")).toBe(release);
    const sourceId = key?.slice(dataset.id.length + 1);
    await snapshot(details).toContainText(`Source ID ${sourceId} ·`);

    await page.reload();
    await expect(notice).toBeVisible();
    await snapshot(details).toContainText(`Source ID ${sourceId} ·`);
    expect(page.url()).toBe(saved.href);
    expect(requested).toEqual(new Set([release]));
    expect(errors).toEqual([]);
  });
}
