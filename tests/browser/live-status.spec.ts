import { expect, test } from "@playwright/test";

test("one persistent status region announces search results, not map movement", async ({
  page,
}) => {
  await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
  await page.goto("/?city=porto");
  const status = page.getByRole("status").filter({ hasText: /records|Searching|Preparing/u });
  await expect(status).toHaveText("71,634 records.");
  const region = await status.elementHandle();
  const field = page.getByRole("combobox", { name: "Find a tree or place" });
  await field.fill("Tilia");
  await field.press("Enter");
  await expect(status).toHaveText("2,676 records for “Tilia”.");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(status).toHaveText("2,676 records for “Tilia”, showing 31–60.");
  // Panning refetches markers; the announcement stays the same.
  const box = await page.locator(".map").boundingBox();
  if (box === null) throw new Error("The map needs a size.");
  const watched = status.evaluate(
    (element) =>
      new Promise<number>((resolve) => {
        let count = 0;
        new MutationObserver(() => count++).observe(element, {
          childList: true,
          characterData: true,
          subtree: true,
        });
        setTimeout(() => resolve(count), 2000);
      }),
  );
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 60, { steps: 6 });
  await page.mouse.up();
  expect(await watched).toBe(0);
  expect(await status.evaluate((element, original) => element === original, region)).toBe(true);
  await expect(page.locator(".notice[aria-live], .loading[aria-live]")).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveCount(1);
});
