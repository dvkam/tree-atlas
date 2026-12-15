import { expect, test } from "@playwright/test";

test("record details show the publisher's status when the normalised status is unknown", async ({
  page,
}) => {
  await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
  await page.goto("/?city=bordeaux&tree=bordeaux%3A8422");
  const details = page.getByRole("region", { name: "Selected tree details" });
  await expect(details).toBeVisible();
  const status = details
    .locator("dt", { hasText: "Status" })
    .locator("xpath=following-sibling::dd");
  await expect(status).toHaveText("Publisher status: MORT");
});
