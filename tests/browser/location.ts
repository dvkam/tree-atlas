import type { Page } from "@playwright/test";
import { locationDefinition } from "../../src/datasets.ts";
import type { DatasetId } from "../../src/datasets.ts";

export async function chooseInventory(page: Page, id: DatasetId, city: string) {
  const nav = page.getByRole("navigation", { name: "Inventory locations" });
  await nav.waitFor();
  const country = nav.getByRole("combobox", { name: "Country", exact: true });
  if (await country.count()) await country.selectOption(locationDefinition(id).country);
  const picker = page.getByRole("combobox", { name: "Inventory location", exact: true });
  if (await picker.count()) {
    await picker.focus();
    await picker.selectOption(id);
  } else
    await nav
      .getByRole("button", { name: new RegExp(city.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"), "u") })
      .click();
}
