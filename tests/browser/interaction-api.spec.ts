import { expect, test } from "@playwright/test";

declare global {
  interface Window {
    atlasTestEvents?: { source: string; type: string | null }[];
  }
}

let browserErrors: string[] = [];

test.beforeEach(async ({ page }) => {
  browserErrors = [];
  page.on("pageerror", (error) => browserErrors.push(error.message));
  await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
  await page.route("https://mapserver.dataspace.copernicus.eu/**", (route) => route.abort());
  await page.goto("/");
  await expect(page.getByRole("list", { name: "Tree records" })).toBeVisible();
});

test.afterEach(() => {
  expect(browserErrors).toEqual([]);
});

test("window.treeAtlas drives every core UI workflow and records human clicks", async ({
  page,
}) => {
  const meta = await page.evaluate(() => {
    const api = window.treeAtlas;
    if (api === undefined) throw new Error("window.treeAtlas is missing");
    return {
      version: api.version,
      descriptorCount: api.describe().length,
      phase: api.getState().phase,
      activeCity: api.getState().activeCity,
      availableActions: api.getState().availableActions,
    };
  });

  expect(meta.version).toBe("1.0.0");
  expect(meta.descriptorCount).toBe(44);
  expect(meta.phase).toBe("ready");
  expect(meta.activeCity).toBe("vienna");
  expect(meta.availableActions).toContain("search.submit");
  expect(meta.availableActions).toContain("map.zoomIn");

  // Machine-driven search draft + submit
  const searchResult = await page.evaluate(async () => {
    const api = window.treeAtlas;
    if (api === undefined) throw new Error("window.treeAtlas is missing");
    await api.actions.setSearchDraft("Acer");
    const submitted = await api.actions.submitSearch();
    await api.waitFor(
      (s) => s.view.q === "Acer" && !s.results.loading && s.results.items.length > 0,
    );
    const first = api.getState().results.items[0];
    if (first === undefined) throw new Error("Expected at least one search result");
    return {
      ok: submitted.ok,
      q: api.getState().view.q,
      firstKey: `${first.dataset}:${first.sourceId}`,
    };
  });
  expect(searchResult.ok).toBe(true);
  expect(searchResult.q).toBe("Acer");
  await expect(page).toHaveURL(/q=Acer/u);

  // Machine-driven tree selection + detail close
  const detailCheck = await page.evaluate(async (key) => {
    const api = window.treeAtlas;
    if (api === undefined) throw new Error("window.treeAtlas is missing");
    const selected = await api.actions.selectTree(key);
    await api.waitFor((s) => s.detail.tree !== null);
    const openKey = api.getState().detail.selectedKey;
    const closed = await api.actions.closeDetail();
    await api.waitFor((s) => s.detail.selectedKey === null);
    return {
      selectedOk: selected.ok,
      openKey,
      closedOk: closed.ok,
      afterCloseKey: api.getState().detail.selectedKey,
    };
  }, searchResult.firstKey);
  expect(detailCheck).toEqual({
    selectedOk: true,
    openKey: searchResult.firstKey,
    closedOk: true,
    afterCloseKey: null,
  });

  // Machine-driven pagination, canopy toggle, map zoom, area filter, and clear filters
  const mapAndFilterCheck = await page.evaluate(async () => {
    const api = window.treeAtlas;
    if (api === undefined) throw new Error("window.treeAtlas is missing");
    const next = await api.actions.nextResultsPage();
    await api.waitFor((s) => s.results.offset === 30);
    const prev = await api.actions.previousResultsPage();
    await api.waitFor((s) => s.results.offset === 0);

    const canopyOn = await api.actions.setCanopy(true);
    const beforeZoom = api.getState().map.zoom;
    const zoomedIn = await api.actions.zoomIn();
    const afterZoom = api.getState().map.zoom;
    const searchedArea = await api.actions.searchThisArea();
    const areaApplied = api.getState().view.area !== null;
    const cleared = await api.actions.clearFilters();
    const afterClear = { q: api.getState().view.q, area: api.getState().view.area };

    return {
      nextOk: next.ok,
      prevOk: prev.ok,
      canopyOk: canopyOn.ok,
      zoomedInOk: zoomedIn.ok,
      zoomDelta: afterZoom - beforeZoom,
      searchedAreaOk: searchedArea.ok,
      areaApplied,
      clearedOk: cleared.ok,
      afterClear,
    };
  });
  expect(mapAndFilterCheck).toMatchObject({
    nextOk: true,
    prevOk: true,
    canopyOk: true,
    zoomedInOk: true,
    searchedAreaOk: true,
    areaApplied: true,
    clearedOk: true,
    afterClear: { q: "", area: null },
  });
  expect(mapAndFilterCheck.zoomDelta).toBeGreaterThanOrEqual(1);

  // Out-of-coverage location returns structured not_found error
  const outOfCoverage = await page.evaluate(async () => {
    const api = window.treeAtlas;
    if (api === undefined) throw new Error("window.treeAtlas is missing");
    const res = await api.actions.locateNearMe([0, 0]);
    return res.ok ? { ok: true } : { ok: false, code: res.code };
  });
  expect(outOfCoverage).toEqual({ ok: false, code: "not_found" });

  // Nonexistent or stale map group returns structured not_found error without mutating group state
  const missingGroup = await page.evaluate(async () => {
    const api = window.treeAtlas;
    if (api === undefined) throw new Error("window.treeAtlas is missing");
    const res = await api.actions.openGroup({ id: 999_999, part: null });
    return {
      result: res.ok ? { ok: true } : { ok: false, code: res.code },
      activeGroup: api.getState().group.active,
    };
  });
  expect(missingGroup).toEqual({
    result: { ok: false, code: "not_found" },
    activeGroup: null,
  });

  // Human UI click emits source: "human" through window.treeAtlas
  await page.evaluate(() => {
    const api = window.treeAtlas;
    if (api === undefined) throw new Error("window.treeAtlas is missing");
    const seen: { source: string; type: string | null }[] = [];
    window.atlasTestEvents = seen;
    api.subscribe((event) => {
      if (event.kind === "action") {
        seen.push({ source: event.source, type: event.result.action?.type ?? null });
      }
    });
  });

  await page.getByRole("checkbox", { name: /Canopy/i }).click();
  await expect
    .poll(() => page.evaluate(() => window.atlasTestEvents ?? []))
    .toContainEqual({ source: "human", type: "canopy.set" });

  // Home reset restores clean default Vienna view
  const reset = await page.evaluate(async () => {
    const api = window.treeAtlas;
    if (api === undefined) throw new Error("window.treeAtlas is missing");
    const res = await api.actions.resetHome();
    await api.waitFor((s) => s.phase === "ready" && s.activeCity === "vienna" && !s.view.canopy);
    return { ok: res.ok, view: api.getState().view };
  });
  expect(reset.ok).toBe(true);
  expect(reset.view).toMatchObject({
    city: "vienna",
    q: "",
    area: null,
    tree: null,
    canopy: false,
  });
});

test("keyboard and machine actions share the source disclosure and search choices", async ({
  page,
}) => {
  const notes = page.locator(".source-notes-body");
  await page.getByText("Source notes", { exact: true }).press("Enter");
  await expect(notes).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.treeAtlas?.getState().sourceNotesOpen))
    .toBe(true);
  await page.evaluate(async () => {
    await window.treeAtlas?.actions.setSourceNotesOpen(false);
  });
  await expect(notes).toBeHidden();
  const field = page.getByRole("combobox", { name: "Find a tree or place" });
  await field.fill("Porto");
  await field.press("ArrowDown");
  const key = await page.evaluate(() => window.treeAtlas?.getState().search.highlightedKey);
  expect(key).toBe("city:porto");
  await field.press("Escape");
  const highlighted = await page.evaluate(async () => {
    const moved = await window.treeAtlas?.actions.moveSearchHighlight("next");
    return moved?.state.search.highlightedKey;
  });
  expect(highlighted).toBe(key);
  await expect(page.getByRole("listbox").getByRole("option", { selected: true })).toContainText(
    "Porto",
  );
  await field.press("Enter");
  await expect(page).toHaveURL(/city=porto/u);
});

test("machine actions reproduce shift zoom, arrow-key panning and point zoom", async ({ page }) => {
  const map = page.locator(".map");
  await expect(map).toBeVisible();
  const zoom = () => page.evaluate(() => window.treeAtlas?.getState().map.zoom);
  const viewport = () => page.evaluate(() => window.treeAtlas?.getState().map.viewport);
  const start = await zoom();
  if (start === undefined) throw new Error("Missing zoom");
  await page.getByRole("button", { name: "Zoom in", exact: true }).click({ modifiers: ["Shift"] });
  await expect.poll(zoom).toBe(start + 3);
  await expect(map).toBeFocused();
  const before = await viewport();
  await page.keyboard.press("ArrowRight");
  await expect.poll(viewport).not.toEqual(before);
  await page.evaluate(async () => {
    await window.treeAtlas?.actions.panMapBy(-80, 0);
  });
  await expect.poll(viewport).toEqual(before);
  await page.evaluate(async () => {
    await window.treeAtlas?.actions.zoomOut(3);
  });
  await expect.poll(zoom).toBe(start);
  await page.evaluate(async () => {
    await window.treeAtlas?.actions.zoomMapAround(100, 100, 15);
  });
  await expect.poll(zoom).toBe(15);
});

test("only currently available external links can be followed by name", async ({ page }) => {
  const links = await page.evaluate(() => window.treeAtlas?.getState().links);
  await expect(page.locator(".source-links a").first()).toHaveAttribute(
    "href",
    links?.source ?? "",
  );
  expect(
    await page.evaluate(async () => (await window.treeAtlas?.actions.openLink("canopy"))?.ok),
  ).toBe(false);
  await page.route("https://github.com/dvkam/tree-atlas", (route) =>
    route.fulfill({ body: "Project page" }),
  );
  await page.evaluate(() => {
    void window.treeAtlas?.actions.openLink("project");
  });
  await expect(page).toHaveURL("https://github.com/dvkam/tree-atlas");
});
