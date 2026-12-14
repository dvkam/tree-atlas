import { expect, test } from "@playwright/test";
import { blockExternalTiles, ready, reference, url } from "./helpers.ts";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ context }) => {
  await blockExternalTiles(context);
});

test("machine client drives every core UI journey through window.treeAtlas without DOM clicks", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto(url("vienna"));
  await ready(page, "vienna");

  // 1. Introspection and validation
  const meta = await page.evaluate(async () => {
    const api = window.treeAtlas;
    if (!api) throw new Error("window.treeAtlas is missing");
    const descriptions = api.describe();
    const invalid = await api.dispatch({ type: "city.select", city: "atlantis" });
    return {
      version: api.version,
      actionCount: descriptions.length,
      availableCount: api.getState().availableActions.length,
      invalid,
    };
  });

  expect(meta.version).toBe("1.0.0");
  expect(meta.actionCount).toBe(38);
  expect(meta.availableCount).toBeGreaterThanOrEqual(30);
  expect(meta.invalid).toMatchObject({ ok: false, code: "invalid_action" });

  // 2. Machine-driven city switch, search draft/highlight/submit, canopy toggle, tree select, detail close, clear filters
  const expected = reference("porto", "common-genus");
  const firstId = expected.pages.find((item) => item.kind === "first")?.ids[0];
  if (firstId === undefined) throw new Error("Expected porto fixture record");

  const switched = await page.evaluate(async () => {
    const api = window.treeAtlas;
    if (!api) throw new Error("window.treeAtlas is missing");
    return api.actions.selectCity("porto");
  });
  expect(switched).toMatchObject({ ok: true });
  await ready(page, "porto");

  const searchResult = await page.evaluate(async (queryText) => {
    const api = window.treeAtlas;
    if (!api) throw new Error("window.treeAtlas is missing");
    const draftRes = await api.actions.setSearchDraft(queryText);
    const submitRes = await api.actions.submitSearch(queryText);
    return { draftRes, submitRes };
  }, expected.q);
  expect(searchResult.draftRes).toMatchObject({ ok: true });
  expect(searchResult.submitRes).toMatchObject({ ok: true });
  await ready(page, "porto", expected.total);

  const canopyAndTree = await page.evaluate(
    async ({ treeKey }) => {
      const api = window.treeAtlas;
      if (!api) throw new Error("window.treeAtlas is missing");
      const canopyOn = await api.actions.setCanopy(true);
      const canopyOff = await api.actions.setCanopy(false);
      const selected = await api.actions.selectTree(treeKey);
      return { canopyOn, canopyOff, selected };
    },
    { treeKey: `porto:${firstId}` },
  );
  expect(canopyAndTree.canopyOn).toMatchObject({ ok: true });
  expect(canopyAndTree.canopyOff).toMatchObject({ ok: true });
  expect(canopyAndTree.selected).toMatchObject({ ok: true });
  await expect(page.getByRole("region", { name: "Selected tree details" })).toBeVisible();

  // 3. Machine-driven map zoom, detail close, filter clear, and human/machine event parity
  const closedAndCleared = await page.evaluate(async () => {
    const api = window.treeAtlas;
    if (!api) throw new Error("window.treeAtlas is missing");
    const seen: { type: string; source: string }[] = [];
    const unsubscribe = api.subscribe((event) => {
      if (event.kind === "action" && event.result.ok) {
        seen.push({ type: event.result.action.type, source: event.source });
      }
    });
    const zoomIn = await api.actions.zoomIn();
    const zoomOut = await api.actions.zoomOut();
    const closeDetail = await api.actions.closeDetail();
    const clearFilters = await api.actions.clearFilters();
    unsubscribe();
    return { zoomIn, zoomOut, closeDetail, clearFilters, seen };
  });

  expect(closedAndCleared.zoomIn).toMatchObject({ ok: true });
  expect(closedAndCleared.zoomOut).toMatchObject({ ok: true });
  expect(closedAndCleared.closeDetail).toMatchObject({ ok: true });
  expect(closedAndCleared.clearFilters).toMatchObject({ ok: true });
  expect(closedAndCleared.seen).toEqual([
    { type: "map.zoomIn", source: "machine" },
    { type: "map.zoomOut", source: "machine" },
    { type: "detail.close", source: "machine" },
    { type: "filters.clear", source: "machine" },
  ]);
  await ready(page, "porto");

  // 4. Verify human button click emits the exact same typed action with source: "human"
  await page.evaluate(() => {
    const recorded: { type: string; source: string }[] = [];
    window.treeAtlas?.subscribe((event) => {
      if (event.kind === "action" && event.result.ok) {
        recorded.push({ type: event.result.action.type, source: event.source });
      }
    });
    Reflect.set(window, "recordedHumanActions", recorded);
  });

  await page.getByRole("checkbox", { name: /Show canopy/i }).click();
  const humanActions = await page.evaluate((): unknown =>
    Reflect.get(window, "recordedHumanActions"),
  );
  expect(humanActions).toContainEqual({ type: "canopy.set", source: "human" });
  expect(errors).toEqual([]);
});
