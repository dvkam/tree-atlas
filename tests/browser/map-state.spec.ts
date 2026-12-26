import { expect, test } from "@playwright/test";

test("the changed viewport and its pending markers are published together", async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
  await page.goto("/?city=porto&q=TILIA");
  await page.waitForFunction(() => {
    const s = window.treeAtlas?.getState();
    return (
      s?.map.ready &&
      !s.map.preview &&
      s.map.viewport !== null &&
      s.results.total === 2676 &&
      !s.results.loading
    );
  });
  const result = await page.evaluate(async () => {
    const atlas = window.treeAtlas;
    if (!atlas) throw new Error("Missing controller");
    const start = JSON.stringify(atlas.getState().map.viewport);
    const post = Object.getOwnPropertyDescriptor(Worker.prototype, "postMessage");
    const original: unknown = post?.value;
    if (!post || typeof original !== "function") throw new Error("Missing worker message hook");
    const queue: (() => void)[] = [];
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
      const [message] = args;
      const send = () => {
        Reflect.apply(original, this, args);
      };
      if (message && typeof message === "object" && "kind" in message && message.kind === "query")
        queue.push(send);
      else send();
    };
    try {
      const action = await atlas.actions.panMapBy(170, 35);
      if (!action.ok) throw new Error(action.message);
      const changed = await atlas.waitFor((s) => JSON.stringify(s.map.viewport) !== start);
      return { updating: changed.map.updating, pending: queue.length };
    } finally {
      Object.defineProperty(Worker.prototype, "postMessage", post);
      for (const send of queue) send();
    }
  });
  expect(result.updating).toBe(true);
  expect(result.pending).toBeGreaterThan(0);
  await page.waitForFunction(() => {
    const s = window.treeAtlas?.getState();
    return s?.map.ready && !s.map.updating && !s.results.loading;
  });
  await expect(page.locator(".map-panel")).toHaveAttribute("aria-busy", "false");
});
