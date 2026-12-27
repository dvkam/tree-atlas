import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("https://**", (route) => route.abort());
});

async function ready(page: Page) {
  const request = page.waitForResponse(
    (response) => response.url().endsWith("/api/v1/query") && response.ok(),
  );
  await page.goto("/?city=porto");
  await request;
  await page.waitForFunction(() => {
    const state = window.treeAtlas?.getState();
    return state?.results.total === 71634 && state.map.ready && !state.results.loading;
  });
  await expect(page.locator(".source-fallback")).toHaveCount(0);
}

test("later pages reuse markers and a failed search opens the pinned worker", async ({ page }) => {
  const workers: string[] = [];
  page.on("worker", (worker) => workers.push(worker.url()));
  await ready(page);
  const next = page.waitForRequest(
    (request) =>
      request.url().endsWith("/api/v1/query") &&
      request.postData()?.includes('"includeMarkers":false') === true,
  );
  await page.evaluate(async () => {
    await window.treeAtlas?.actions.nextResultsPage();
  });
  await next;
  await page.waitForFunction(
    () =>
      window.treeAtlas?.getState().results.offset === 30 &&
      !window.treeAtlas.getState().results.loading,
  );
  expect(workers).toHaveLength(0);
  await page.route("**/api/v1/query", (route) => route.fulfill({ status: 503, json: {} }));
  await page.evaluate(async () => {
    await window.treeAtlas?.actions.submitSearch("Acer");
  });
  await expect(page.locator(".source-fallback")).toBeVisible();
  await expect(page.locator("#results-heading")).toContainText("8,639");
  expect(workers).toHaveLength(1);
});

test("a failed server group cannot open an unrelated worker cluster", async ({ page }) => {
  await ready(page);
  await page.evaluate(async () => {
    await window.treeAtlas?.actions.setMapCenterZoom([-8.62756, 41.14788], 19);
  });
  await page.waitForFunction(() => {
    const state = window.treeAtlas?.getState();
    return (
      state?.map.zoom === 19 &&
      !state.results.loading &&
      state.map.markers.some((m) => m.kind === "cluster" && m.members)
    );
  });
  await page.route("**/api/v1/cluster-members", (route) =>
    route.fulfill({ status: 503, json: {} }),
  );
  await page.evaluate(async () => {
    const marker = window.treeAtlas
      ?.getState()
      .map.markers.find((m) => m.kind === "cluster" && m.members);
    if (marker?.kind !== "cluster") throw new Error("Missing test cluster");
    await window.treeAtlas?.actions.openGroup({ id: marker.id, part: marker.part ?? null });
  });
  await expect(page.locator(".source-fallback")).toBeVisible();
  await page.waitForFunction(() => {
    const state = window.treeAtlas?.getState();
    return state?.group.active === null && state.results.total === 71634 && !state.results.loading;
  });
});

test("a missing archive stays on the saved version", async ({ page }) => {
  await page.route("**/api/v1/datasets/porto/porto-ac49bc8ef867a843", (route) =>
    route.fulfill({ status: 404, json: {} }),
  );
  await page.goto("/?city=porto&release=porto-ac49bc8ef867a843");
  await expect(page.locator(".source-fallback")).toBeVisible();
  await expect(page.locator("#results-heading")).toContainText("2,328");
  await expect(page).toHaveURL(/release=porto-ac49bc8ef867a843/u);
});

test("the API returns exact London markers without the large worker payloads", async ({ page }) => {
  const assets: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.endsWith(".bin")) assets.push(r.url());
  });
  await page.goto("/?city=london&q=Acer");
  await page.waitForFunction(() => {
    const state = window.treeAtlas?.getState();
    return (
      state?.results.total === 150303 &&
      state.map.ready &&
      !state.map.preview &&
      !state.results.loading
    );
  });
  await expect(page.locator(".source-fallback")).toHaveCount(0);
  expect(assets).toEqual([]);
  await expect(page.locator(".tree-list button")).toHaveCount(30);
  expect(await page.evaluate(() => window.treeAtlas?.getState().results.items[0]?.sourceId)).toBe(
    "100",
  );
});

test("the server and worker distinguish voiced kana in the same Tokyo release", async ({
  page,
}) => {
  await page.goto("/?city=tokyo&q=ｱｵｷﾞﾘ");
  const heading = page.locator("#results-heading");
  await expect(heading).toContainText("2,022");
  await expect(page.locator(".source-fallback")).toHaveCount(0);
  const search = page.getByRole("combobox", { name: "Find a tree or place" });
  await search.fill("アオキリ");
  await search.press("Enter");
  await expect.poll(() => page.evaluate(() => window.treeAtlas?.getState().results.total)).toBe(0);
  await page.route("**/api/v1/query", (route) => route.fulfill({ status: 503, json: {} }));
  await search.fill("アオギリ");
  await search.press("Enter");
  await expect(page.locator(".source-fallback")).toBeVisible();
  await expect(heading).toContainText("2,022");
});

for (const [city, count] of [
  ["london", 1111784],
  ["repentigny", 260932],
] as const) {
  for (const mode of ["valid", "missing", "corrupt"] as const) {
    test(`${city} uses exact fallback geometry with a ${mode} accelerator`, async ({ page }) => {
      const assets: string[] = [];
      page.on("request", (r) => {
        if (r.url().endsWith("/geometry.bin")) assets.push(new URL(r.url()).pathname);
      });
      await page.route("**/api/v1/query", (r) => r.fulfill({ status: 503, json: {} }));
      if (mode !== "valid")
        await page.route("**/accelerators/**/geometry.bin", (r) =>
          r.fulfill({ status: mode === "missing" ? 404 : 200, body: "bad" }),
        );
      await page.goto("/?city=" + city);
      await expect(page.locator(".source-fallback")).toBeVisible();
      await page.waitForFunction((total) => {
        const s = window.treeAtlas?.getState();
        return (
          s?.results.total === total &&
          !s.results.loading &&
          s.map.ready &&
          !s.map.preview &&
          s.map.markerCount > 0
        );
      }, count);
      expect(assets.filter((p) => p.includes("/accelerators/"))).toHaveLength(1);
      expect(assets.filter((p) => p.includes("/releases/"))).toHaveLength(mode === "valid" ? 0 : 1);
    });
  }
}
