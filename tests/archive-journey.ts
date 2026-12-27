import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { datasetSchema } from "../src/domain.ts";

export function savedRecordJourney(release: string, api = false) {
  const dataset = datasetSchema.parse(
    JSON.parse(readFileSync(`public/data/releases/${release}/dataset.json`, "utf8")),
  );
  test(`saved records reopen in ${release}`, async ({ page }) => {
    test.setTimeout(120_000);
    const snapshot = expect.configure({ timeout: 45_000 });
    await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    let apiDetails = 0;
    page.on("response", (response) => {
      if (response.url().endsWith("/api/v1/detail") && response.ok()) apiDetails++;
    });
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

    if (api && process.env["ATLAS_WORLD"] === "1") expect(apiDetails).toBeGreaterThan(0);
    await page.reload();
    await expect(notice).toBeVisible();
    await snapshot(details).toContainText(`Source ID ${sourceId} ·`);
    expect(page.url()).toBe(saved.href);
    if (api && process.env["ATLAS_WORLD"] === "1") {
      expect(apiDetails).toBeGreaterThanOrEqual(2);
      await expect(page.locator(".source-fallback")).toHaveCount(0);
    }
    if (!api || requested.size) expect(requested).toEqual(new Set([release]));
    expect(errors).toEqual([]);
  });
}
