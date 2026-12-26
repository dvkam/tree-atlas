import { test, expect } from "@playwright/test";

test("Google receives only the selected position after explicit activation", async ({
  page,
  context,
}) => {
  const requests: string[] = [];
  await context.route("https://www.google.com/**", (route) => {
    requests.push(route.request().url());
    return route.fulfill({ contentType: "text/plain", body: "Test panorama" });
  });
  await context.route("https://tile.openstreetmap.org/**", (route) => route.abort());
  await page.goto("/?city=vienna&tree=vienna%3A831643080");
  const link = page.getByRole("link", { name: /Nearby Street View/u });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  const url = await link.getAttribute("href");
  if (!url) throw new Error("Missing panorama destination");
  const position = await page.evaluate(() => window.treeAtlas?.getState().detail.tree?.position);
  if (!position) throw new Error("Missing position");
  expect(new URL(url).origin).toBe("https://www.google.com");
  expect(Object.fromEntries(new URL(url).searchParams)).toEqual({
    api: "1",
    map_action: "pano",
    viewpoint: position[1] + "," + position[0],
  });
  expect(requests).toEqual([]);
  const [tab] = await Promise.all([context.waitForEvent("page"), link.press("Enter")]);
  await tab.close();
  await expect.poll(() => requests).toEqual([url]);
  const [machine] = await Promise.all([
    context.waitForEvent("page"),
    page.evaluate(() => window.treeAtlas?.actions.openLink("imagery")),
  ]);
  await machine.close();
  await expect.poll(() => requests).toEqual([url, url]);
  await page.getByRole("button", { name: "Close tree details" }).click();
  await expect
    .poll(() => page.evaluate(() => window.treeAtlas?.getState().links.imagery))
    .toBeUndefined();
  expect(
    await page.evaluate(async () => (await window.treeAtlas?.actions.openLink("imagery"))?.ok),
  ).toBe(false);
  await page.goto("/?city=camden&release=camden-d53cf4a979a41bd9&tree=camden%3Arow-2424.zspv-5qdd");
  await expect(page.getByRole("region", { name: "Selected tree details" })).toContainText(
    "Location not recorded",
  );
  await expect(link).toHaveCount(0);
  expect(
    await page.evaluate(async () => (await window.treeAtlas?.actions.openLink("imagery"))?.ok),
  ).toBe(false);
  expect(requests).toHaveLength(2);
});
