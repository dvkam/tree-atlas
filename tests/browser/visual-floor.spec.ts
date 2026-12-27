import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * Release gate 3 floors, measured in the browser over composited backgrounds:
 * text contrast, field borders and focus ring, touch targets, text sizes and the phone fold.
 */
test.beforeEach(async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
});

type Audit = {
  lowContrast: string[];
  smallText: string[];
  offScale: string[];
  smallTargets: string[];
};

/** Runs in the page. Inline links inside the map attribution sentence are exempt from size. */
function audit(): Audit {
  const parse = (value: string) => (value.match(/[\d.]+/gu) ?? []).map(Number);
  const luminance = ([r = 0, g = 0, b = 0]: number[]) => {
    const linear = (c: number) => {
      const v = c / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  };
  const ratio = (a: number[], b: number[]) => {
    const [x, y] = [luminance(a), luminance(b)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  const over = (top: number[], under: number[], alpha: number) =>
    top.slice(0, 3).map((v, i) => v * alpha + (under[i] ?? 0) * (1 - alpha));
  const backdrop = (element: Element) => {
    const layers: number[][] = [];
    for (let e: Element | null = element; e !== null; e = e.parentElement) {
      const colour = parse(getComputedStyle(e).backgroundColor);
      const alpha = colour.length === 4 ? (colour[3] ?? 1) : 1;
      if (alpha > 0) layers.push([...colour.slice(0, 3), alpha]);
      if (alpha >= 1) break;
    }
    let out = [255, 255, 255];
    for (const layer of layers.reverse()) out = over(layer, out, layer[3] ?? 1);
    return out;
  };
  const shown = (element: Element) => {
    const style = getComputedStyle(element);
    return (
      style.visibility !== "hidden" &&
      style.display !== "none" &&
      element.closest(".visually-hidden, .leaflet-tile-container") === null
    );
  };
  const root = getComputedStyle(document.documentElement);
  const scale = new Set(
    ["label", "caption", "body", "control", "title", "display", "mast", "city"].map((step) =>
      parseFloat(root.getPropertyValue(`--text-${step}`)),
    ),
  );
  const result: Audit = { lowContrast: [], smallText: [], offScale: [], smallTargets: [] };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const text = node.textContent?.trim() ?? "";
    const element = node.parentElement;
    if (text === "" || element === null || !shown(element)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const box = range.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) continue;
    const style = getComputedStyle(element);
    let opacity = 1;
    for (let e: Element | null = element; e !== null; e = e.parentElement)
      opacity *= Number(getComputedStyle(e).opacity);
    const colour = parse(style.color);
    const under = backdrop(element);
    const value = ratio(over(colour, under, (colour[3] ?? 1) * opacity), under);
    const label = `${element.tagName.toLowerCase()}.${element.className} “${text.slice(0, 30)}”`;
    if (value < 4.5 && element.closest(":disabled") === null)
      result.lowContrast.push(`${label} ${value.toFixed(2)}:1`);
    const size = parseFloat(style.fontSize);
    const upper = style.textTransform === "uppercase" || text === text.toUpperCase();
    if (size < 13 && !(upper && size >= 12)) result.smallText.push(`${label} ${size}px`);
    if (!scale.has(size)) result.offScale.push(`${label} ${size}px`);
  }
  // Placeholder text, field borders and the focus ring.
  for (const field of document.querySelectorAll<HTMLElement>("#tree-search, select")) {
    const under = backdrop(field.parentElement ?? field);
    const border = ratio(parse(getComputedStyle(field).borderTopColor), under);
    if (border < 3) result.lowContrast.push(`${field.tagName} border ${border.toFixed(2)}:1`);
    if (field instanceof HTMLInputElement) {
      const placeholder = ratio(
        parse(getComputedStyle(field, "::placeholder").color),
        backdrop(field),
      );
      if (placeholder < 4.5) result.lowContrast.push(`placeholder ${placeholder.toFixed(2)}:1`);
    }
  }
  const swatch = document.createElement("i");
  swatch.style.color = "var(--color-focus)";
  document.body.append(swatch);
  const focus = parse(getComputedStyle(swatch).color);
  swatch.remove();
  for (const surface of document.querySelectorAll(".sidebar, .notice, .tree-detail, .map-key")) {
    const value = ratio(focus, backdrop(surface));
    if (value < 3)
      result.lowContrast.push(`focus ring on ${surface.className} ${value.toFixed(2)}:1`);
  }
  const controls = document.querySelectorAll(
    'a[href], button, input, select, summary, [role="option"], .leaflet-marker-icon[tabindex]',
  );
  for (const control of controls) {
    if (!shown(control) || control.closest(".leaflet-control-attribution") !== null) continue;
    // A checkbox's target is its label.
    const target =
      control instanceof HTMLInputElement ? (control.closest("label") ?? control) : control;
    const box = target.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) continue;
    // Sub-pixel layout can give 43.99 px for a 44 px box.
    if (Math.round(box.width) < 44 || Math.round(box.height) < 44)
      result.smallTargets.push(
        `${control.tagName.toLowerCase()} “${(control.getAttribute("aria-label") ?? control.textContent ?? "").trim().slice(0, 30)}” ${Math.round(box.width)}×${Math.round(box.height)}`,
      );
  }
  return result;
}

async function check(page: Page, state: string) {
  // Measure settled colours, not a reveal halfway through its fade.
  await page.evaluate(() => Promise.all(document.getAnimations().map((motion) => motion.finished)));
  const found = await page.evaluate(audit);
  expect.soft(found.lowContrast, `${state}: contrast`).toEqual([]);
  expect
    .soft(found.smallText, `${state}: text below 13 px (12 px for uppercase labels)`)
    .toEqual([]);
  expect.soft(found.offScale, `${state}: font size outside the named type scale`).toEqual([]);
  expect.soft(found.smallTargets, `${state}: targets below 44 × 44 px`).toEqual([]);
}

async function walk(page: Page) {
  await page.goto("/?city=amsterdam");
  await expect(page.getByRole("heading", { name: "326,518 records" })).toBeVisible();
  await check(page, "first load (with Show all records)");
  const field = page.getByRole("combobox", { name: "Find a tree or place" });
  await field.fill("Tilia");
  await expect(page.getByRole("listbox", { name: "Search suggestions" })).toBeVisible();
  await check(page, "suggestions");
  await field.press("Enter");
  await expect(page.getByRole("heading", { name: /^[\d,]+ records$/u })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Results pages" })).toBeVisible();
  await check(page, "search results");
  await page.getByRole("list", { name: "Tree records" }).getByRole("button").first().click();
  await expect(page.getByRole("region", { name: "Selected tree details" })).toBeVisible();
  await page.locator(".source-footer details").evaluate((details) => {
    if (details instanceof HTMLDetailsElement) details.open = true;
  });
  await check(page, "record details and source notes");
  await page.goto("/?city=porto&q=zzqqxx&tree=vienna:831570994");
  await expect(page.getByRole("heading", { name: /No records match/u })).toBeVisible();
  await expect(page.getByRole("heading", { name: "This record belongs to Vienna" })).toBeVisible();
  await check(page, "empty result and recovery notice");
  await page.goto("/?city=notacity");
  await expect(page.getByRole("heading", { name: /could not open the inventory/u })).toBeVisible();
  await check(page, "unknown inventory");
}

test("text, borders, focus ring, targets and type scale meet the floor on a desktop", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await walk(page);
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("text, borders, focus ring, targets and type scale meet the floor on a phone", async ({
    page,
  }) => {
    await walk(page);
  });
});

test.describe("small phone", () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  test("the search field is fully visible without scrolling at 360 × 740", async ({ page }) => {
    await page.goto("/?city=vienna");
    const field = page.getByRole("combobox", { name: "Find a tree or place" });
    await expect(field).toBeVisible();
    // Read both boxes in the same frame. The status above them changes when
    // the inventory opens and can otherwise move between Playwright calls.
    const { top, bottom, gap } = await field.evaluate((input) => {
      const fieldBox = input.getBoundingClientRect();
      const help = document.getElementById("search-help");
      if (!help) throw Error("Missing progress message");
      const helpBox = help.getBoundingClientRect();
      return { top: fieldBox.top, bottom: fieldBox.bottom, gap: helpBox.top - fieldBox.bottom };
    });
    expect(top).toBeGreaterThanOrEqual(0);
    expect(bottom).toBeLessThanOrEqual(740);
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(24);
  });
});

test("after a search on a 1440 × 900 desktop the first result row is in view", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?city=vienna");
  await expect(page.getByRole("heading", { name: "233,102 records" })).toBeVisible();
  const field = page.getByRole("combobox", { name: "Find a tree or place" });
  await field.fill("Tilia");
  await field.press("Enter");
  await expect(page.getByRole("heading", { name: "26,192 records" })).toBeVisible();
  const row = await page
    .getByRole("list", { name: "Tree records" })
    .getByRole("listitem")
    .first()
    .boundingBox();
  expect((row?.y ?? Infinity) + (row?.height ?? 0)).toBeLessThanOrEqual(900);
  // Counts that change use tabular figures.
  await expect(page.locator("#results-heading")).toHaveCSS("font-variant-numeric", "tabular-nums");
});

// The attribution is a licence obligation: the map key must never cover it, even with the longer
// Copernicus credit wrapping on a narrow phone. Canopy tiles are stubbed, never fetched.
const blankTile = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP4/v37fwAJ5APz1ZxW8QAAAABJRU5ErkJggg==",
  "base64",
);
for (const size of [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
])
  test(`with canopy on, the map key leaves the attribution readable at ${size.width} px`, async ({
    page,
  }) => {
    await page.route("https://mapserver.dataspace.copernicus.eu/**", (route) =>
      route.fulfill({ status: 200, contentType: "image/png", body: blankTile }),
    );
    await page.setViewportSize(size);
    await page.goto("/?city=porto&canopy=1");
    await expect(page.getByRole("heading", { name: "71,634 records" })).toBeVisible();
    const attribution = page.locator(".leaflet-control-attribution");
    await expect(attribution).toContainText("Copernicus");
    const key = page.locator(".map-key");
    await expect(key.getByRole("checkbox")).toBeChecked();
    const [a, k, map] = await Promise.all([
      attribution.boundingBox(),
      key.boundingBox(),
      page.locator(".map").boundingBox(),
    ]);
    if (a === null || k === null || map === null)
      throw new Error("Map, key and attribution need boxes.");
    const overlap =
      a.x < k.x + k.width && k.x < a.x + a.width && a.y < k.y + k.height && k.y < a.y + a.height;
    expect(overlap).toBe(false);
    // Both stay inside the map.
    expect(a.y + a.height).toBeLessThanOrEqual(map.y + map.height + 0.5);
    expect(k.y).toBeGreaterThanOrEqual(map.y);
  });
