import { expect, test } from "@playwright/test";
import { manifestSchema } from "../../src/domain.ts";

test.beforeEach(async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
});

test("multilingual shortcuts leave the search query and city untouched until selection", async ({
  page,
}) => {
  await page.goto("/?city=porto&q=Tilia");
  const field = page.getByRole("combobox", { name: "Find a tree or place" });
  const popup = page.getByRole("listbox", { name: "Search suggestions" });
  const picker = page.getByRole("combobox", { name: "Inventory location", exact: true });
  await expect(picker).toHaveValue("porto");
  const country = page.getByRole("combobox", { name: "Country", exact: true });
  if (await country.count()) await expect(country).toHaveValue("Portugal");
  else await expect(picker).toHaveAccessibleDescription("Portugal");
  await field.fill("France");
  // Fort-de-France in Martinique is a city substring and outranks a country hit.
  const places = popup.getByRole("option", { name: /Inventory · /u });
  await expect(places).toHaveCount(3);
  const french = popup.getByRole("option", { name: /Inventory · France/u });
  const martinique = popup.getByRole("option", { name: /Fort-de-France.*Inventory · Martinique/u });
  await expect(french).toHaveCount(3 - (await martinique.count()));
  const state = await page.evaluate(() => window.treeAtlas?.getState().search);
  expect(state?.cityMatches).toBeGreaterThan(3);
  await expect(field).toHaveAccessibleDescription(/3 of \d+ inventories/u);
  await expect(popup.getByRole("option", { name: /Search for “France”/u })).toHaveCount(1);
  await field.fill("Wien");
  await field.press("ArrowDown");
  await expect(popup.getByRole("option", { selected: true })).toContainText("Vienna (Wien)");
  await field.press("Escape");
  await expect(field).toBeFocused();
  await expect(page).toHaveURL(/city=porto&q=Tilia/u);
  await page.evaluate(async () => {
    await window.treeAtlas?.actions.setSearchDraft("Firenze");
  });
  await expect(popup.getByRole("option", { name: /Florence \(Firenze\).*Italy/u })).toBeVisible();
  await field.press("ArrowDown");
  await field.press("Enter");
  await expect(picker).toHaveValue("florence");
  await expect(page).not.toHaveURL(/q=Tilia/u);
  await page.goBack();
  await expect(picker).toHaveValue("porto");
  await expect(field).toHaveValue("Tilia");
});

test.describe("narrow touch screen", () => {
  test.use({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true });
  test("long names wrap and a touch shortcut switches inventory", async ({ page }) => {
    await page.goto("/?city=luxembourgnational");
    const picker = page.getByRole("combobox", { name: "Inventory location", exact: true });
    await expect(picker).toHaveValue("luxembourgnational");
    const visibleName = page
      .locator(".picker-value bdi")
      .filter({ hasText: "Luxembourg remarkable trees" });
    await expect(visibleName).toHaveText("Luxembourg remarkable trees");
    const rect = await visibleName.boundingBox();
    expect(rect?.height).toBeGreaterThan(24);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    const field = page.getByRole("combobox", { name: "Find a tree or place" });
    await field.fill("Genève");
    await page.getByRole("option", { name: /Geneva.*Switzerland/u }).tap();
    await expect(picker).toHaveValue("geneva");
    await expect(picker).toBeFocused();
  });

  test("browsing another country never opens a city, even on a broken link", async ({ page }) => {
    // Exercise the many-country view with existing valid IDs. All changes stay inside this page.
    await page.route("**/data/places-v1.json", (route) => route.abort());
    await page.route("**/data/manifest.json", async (route) => {
      const response = await route.fetch();
      const manifest = manifestSchema.parse(await response.json());
      for (const row of manifest.datasets) {
        if (row.id !== "vienna" && row.country !== "Portugal") row.country = "Group " + row.id;
      }
      await route.fulfill({ response, json: manifest });
    });
    const picker = page.getByRole("combobox", { name: "Inventory location", exact: true });
    const country = page.getByRole("combobox", { name: "Country", exact: true });
    await page.goto("/?city=unknown&q=Tilia");
    await expect(picker).toBeDisabled();
    await expect(country).toHaveAccessibleDescription(/filters the inventory list/u);
    await expect(country).toHaveAttribute("aria-controls", "inventory-location");
    await country.selectOption("Portugal");
    await expect(page).toHaveURL(/city=unknown&q=Tilia/u);
    await expect(picker).toHaveValue("");
    await picker.selectOption("porto");
    await expect(page.getByRole("heading", { name: "2,676 records" })).toBeVisible();
    const previous = page.url();
    await country.selectOption("Austria");
    expect(page.url()).toBe(previous);
    await expect(picker).toHaveAccessibleDescription("Still viewing Porto, Portugal.");
    expect(await page.evaluate(() => window.treeAtlas?.getState().countryBrowser)).toMatchObject({
      country: "Austria",
      choices: ["vienna"],
    });
    expect(
      await page.evaluate(
        async () => (await window.treeAtlas?.actions.browseCountry("Missing"))?.ok,
      ),
    ).toBe(false);
    await page.evaluate(async () => {
      await window.treeAtlas?.actions.browseCountry("Portugal");
    });
    await expect(picker).toHaveValue("porto");
    await picker.selectOption("lisbon");
    await expect(page).toHaveURL(/city=lisbon/u);
    await expect
      .poll(() => page.evaluate(() => window.treeAtlas?.getState().countryBrowser?.country))
      .toBe("Portugal");
    await country.selectOption("Austria");
    await picker.selectOption("vienna");
    await expect(page).toHaveURL(/city=vienna/u);
    await page.goBack();
    await expect(country).toHaveValue("Portugal");
    await expect(picker).toHaveValue("lisbon");
  });
});

test("keyboard and API country shortcuts focus the full list and preserve the map and query", async ({
  page,
}) => {
  // Exercise the split picker on both small static and larger API catalogues.
  await page.route("**/data/places-v1.json", (route) => route.abort());
  await page.route("**/data/manifest.json", async (route) => {
    const response = await route.fetch();
    const manifest = manifestSchema.parse(await response.json());
    for (const row of manifest.datasets) {
      if (!["France", "Portugal"].includes(row.country)) row.country = "Group " + row.id;
    }
    await route.fulfill({ response, json: manifest });
  });
  await page.goto("/?city=porto&q=Tilia");
  const field = page.getByRole("combobox", { name: "Find a tree or place" });
  const picker = page.locator("#inventory-location");
  await expect(picker).toHaveValue("porto");
  const before = page.url();
  await field.fill("France");
  await field.press("ArrowDown");
  const active = page.getByRole("listbox").getByRole("option", { selected: true });
  await expect(active).toHaveAccessibleName(/Browse France.*inventories/u);
  await field.press("Home");
  await expect(active).toHaveCount(0);
  await expect(field).toBeFocused();
  await field.press("ArrowDown");
  await field.press("Enter");
  await expect(picker).toBeFocused();
  await expect(picker).toHaveValue("");
  await expect(field).toHaveValue("Tilia");
  await expect(field).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("#picker-current")).toContainText("Still viewing Porto");
  expect(page.url()).toBe(before);
  const ids = await picker
    .locator("option:enabled")
    .evaluateAll((options) => options.map((o) => o.getAttribute("value")));
  expect(ids.length).toBeGreaterThan(3);
  expect(await page.evaluate(() => window.treeAtlas?.getState().countryBrowser?.choices)).toEqual(
    ids,
  );
  // Re-selecting today's active city also cancels a pending country change.
  await field.fill("Porto");
  await field.press("ArrowDown");
  await field.press("Enter");
  await expect(picker).toHaveValue("porto");
  await expect(field).toHaveValue("");
  const machine = await page.evaluate(async () => {
    const api = window.treeAtlas;
    if (!api) throw Error("No API");
    const result = await api.actions.setSearchDraft("France");
    const suggestion = result.state.search.choices[0];
    const moved = await api.actions.moveSearchHighlight("next");
    const action = await api.actions.chooseSearchOption({ kind: "country", country: "France" });
    const stale = await api.actions.chooseSearchOption({ kind: "country", country: "France" });
    return {
      suggestion,
      highlighted: moved.state.search.highlightedKey,
      ok: action.ok,
      browser: action.state.countryBrowser,
      stale: stale.ok,
    };
  });
  expect(machine).toMatchObject({
    suggestion: { kind: "country", country: "France", count: ids.length },
    highlighted: "country:France",
    ok: true,
    browser: { country: "France", choices: ids },
    stale: false,
  });
  await expect(picker).toBeFocused();
  await picker.selectOption("paris");
  await expect(page).toHaveURL(/city=paris/u);
});

test("after scrolling, a new query shows the first shortcut and its forced-colour highlight", async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 480 });
  await page.goto("/?city=porto");
  const field = page.locator("#tree-search");
  await field.fill("France");
  await field.press("ArrowUp");
  const list = page.getByRole("listbox");
  const active = list.getByRole("option", { selected: true });
  await expect(active).toContainText("Search for");
  await expect(active).toHaveCSS("outline-style", "solid");
  await field.fill("Wien");
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(0);
  await field.press("ArrowDown");
  await expect(active).toContainText("Vienna (Wien)");
  await field.press("ArrowLeft");
  await expect(active).toHaveCount(0);
  await expect(field).toHaveValue("Wien");
  await expect(field).toBeFocused();
});
