import { chooseInventory } from "./location.ts";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

const vienna = { latitude: 48.2082, longitude: 16.3738 };
let errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

const param = (page: Page, key: string) => new URL(page.url()).searchParams.get(key);
const nearMe = (page: Page) => page.getByRole("button", { name: "Near me" });

test.describe("granted inside an inventory", () => {
  test.use({ geolocation: vienna, permissions: ["geolocation"] });
  test("searches the surrounding area", async ({ page }) => {
    await page.goto("/?city=porto");
    await expect(page.getByRole("heading", { name: "71,634 records" })).toBeVisible();
    await nearMe(page).click();
    await expect(page.getByText(/Showing published records around your location/u)).toBeVisible();
    expect(param(page, "city")).toBe("vienna");
    expect(param(page, "area")).not.toBeNull();
    await expect(page.getByRole("heading", { name: /^[\d,]+ records?$/u })).toBeVisible();
  });
});

test.describe("granted outside every inventory", () => {
  test.use({ geolocation: { latitude: 0, longitude: 0 }, permissions: ["geolocation"] });
  test("explains and keeps the current view", async ({ page }) => {
    await page.goto("/?city=porto&q=Tilia");
    await nearMe(page).click();
    await expect(page.getByText(/outside the available inventory extents/u)).toBeVisible();
    expect(param(page, "city")).toBe("porto");
    expect(param(page, "area")).toBeNull();
  });
});

test("denied location keeps the current view", async ({ page }) => {
  await page.goto("/?city=porto&q=Tilia");
  await nearMe(page).click();
  await expect(page.getByText(/Location was unavailable/u)).toBeVisible();
  expect(param(page, "city")).toBe("porto");
});

/** Holds location answers until the test releases them. */
async function delayLocation(page: Page) {
  await page.addInitScript(() => {
    const waiting: PositionCallback[] = [];
    window.addEventListener("answer-location", (event) => {
      if (!(event instanceof CustomEvent)) return;
      const detail: unknown = event.detail;
      if (!Array.isArray(detail)) return;
      const latitude: unknown = detail[0];
      const longitude: unknown = detail[1];
      if (typeof latitude !== "number" || typeof longitude !== "number") return;
      const success = waiting.shift();
      const coords: GeolocationCoordinates = {
        latitude,
        longitude,
        accuracy: 10,
        altitude: null,
        altitudeAccuracy: null,
        heading: null,
        speed: null,
        toJSON: () => ({ latitude, longitude }),
      };
      success?.({ coords, timestamp: Date.now(), toJSON: () => ({}) });
    });
    Object.defineProperty(window, "pendingLocations", { get: () => waiting.length });
    Object.defineProperty(navigator, "geolocation", {
      value: { getCurrentPosition: (success: PositionCallback) => waiting.push(success) },
    });
  });
}
const pending = (page: Page) =>
  page.evaluate(() => Number(Reflect.get(window, "pendingLocations")));
const answer = (page: Page) =>
  page.evaluate(
    ([latitude, longitude]) =>
      window.dispatchEvent(new CustomEvent("answer-location", { detail: [latitude, longitude] })),
    [vienna.latitude, vienna.longitude],
  );

test("a location answer after a city change does not replace the chosen city", async ({ page }) => {
  await delayLocation(page);
  await page.goto("/?city=geneva");
  await expect(page.getByRole("list", { name: "Tree records" })).toBeVisible();
  await nearMe(page).click();
  await expect(page.getByText("Finding your location…")).toBeVisible();
  await chooseInventory(page, "porto", "Porto");
  await expect(page.getByRole("heading", { name: "71,634 records" })).toBeVisible();
  await expect(page.getByText("Finding your location…")).toHaveCount(0);
  await answer(page);
  expect(await pending(page)).toBe(0);
  await expect(page.getByRole("heading", { name: "71,634 records" })).toBeVisible();
  expect(param(page, "city")).toBe("porto");
  expect(param(page, "area")).toBeNull();
  await expect(page.getByText(/Showing published records around your location/u)).toHaveCount(0);
});

test("a location answer after a search, or a newer request, is ignored", async ({ page }) => {
  await delayLocation(page);
  await page.goto("/?city=porto");
  await expect(page.getByRole("list", { name: "Tree records" })).toBeVisible();
  await nearMe(page).click();
  const field = page.getByRole("combobox", { name: "Find a tree or place" });
  await field.fill("Tilia");
  await field.press("Enter");
  await expect(page.getByRole("heading", { name: "2,676 records" })).toBeVisible();
  await answer(page);
  expect(param(page, "city")).toBe("porto");
  expect(param(page, "q")).toBe("Tilia");
  // Two requests from the same view: only the newer one counts.
  await nearMe(page).click();
  await nearMe(page).click();
  await answer(page);
  expect(param(page, "city")).toBe("porto");
  await answer(page);
  await expect.poll(() => param(page, "city")).toBe("vienna");
  expect(param(page, "area")).not.toBeNull();
});

test("returning through history does not reactivate an abandoned location request", async ({
  page,
}) => {
  await delayLocation(page);
  await page.goto("/?city=porto");
  const results = page.getByRole("heading", { name: "71,634 records" });
  await expect(results).toBeVisible();
  const request = page.evaluate(async () => (await window.treeAtlas?.actions.locateNearMe())?.ok);
  await expect.poll(() => pending(page)).toBe(1);
  const field = page.getByRole("combobox", { name: "Find a tree or place" });
  await field.fill("Tilia");
  await field.press("Enter");
  await expect(page.getByRole("heading", { name: "2,676 records" })).toBeVisible();
  await page.goBack();
  await expect(results).toBeVisible();
  await answer(page);
  expect(await request).toBe(false);
  await expect(page.getByText("Finding your location…")).toHaveCount(0);
  expect(param(page, "city")).toBe("porto");
  expect(param(page, "area")).toBeNull();
});

test("an explicit location supersedes browser location and clears its busy state", async ({
  page,
}) => {
  await delayLocation(page);
  await page.goto("/?city=porto");
  await nearMe(page).click();
  await expect.poll(() => pending(page)).toBe(1);
  await page.evaluate(async () => {
    await window.treeAtlas?.actions.locateNearMe([0, 0]);
  });
  await expect(page.getByText(/outside the available inventory extents/u)).toBeVisible();
  await answer(page);
  expect(await page.evaluate(() => window.treeAtlas?.getState().location.busy)).toBe(false);
  expect(param(page, "city")).toBe("porto");
});
