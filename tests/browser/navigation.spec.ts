import { expect, test } from "@playwright/test";

test("the address bar and the machine API agree through query replacement, Back and Forward", async ({
  page,
}) => {
  await page.route("https://**", (route) => route.abort());
  await page.goto("/?city=PORTO&q=old&q=Rua%20das%20Flores#explore");
  const field = page.getByRole("combobox", { name: "Find a tree or place" });
  await expect(field).toHaveValue("Rua das Flores");
  await expect.poll(() => new URL(page.url()).searchParams.get("city")).toBe("porto");
  const initial = await page.evaluate(() => history.length);
  const query = "Árvore + 서울 & 東京 / ? = #";
  const send = async () => {
    const ok = await page.evaluate(async (q) => {
      const api = window.treeAtlas;
      if (!api) throw Error("Missing controller");
      const action = await api.actions.submitSearch(q);
      await api.waitFor((s) => s.view.q === q && !s.results.loading);
      return action.ok;
    }, query);
    expect(ok).toBe(true);
    await expect(field).toHaveValue(query);
  };
  await send();
  expect(new URL(page.url()).searchParams.get("q")).toBe(query);
  expect(new URL(page.url()).hash).toBe("#explore");
  await send();
  expect(await page.evaluate(() => history.length)).toBe(initial + 1);
  await page.goBack();
  await expect(field).toHaveValue("Rua das Flores");
  await page.goForward();
  await expect(field).toHaveValue(query);
  await expect.poll(() => page.evaluate(() => window.treeAtlas?.getState().view.q)).toBe(query);
});
