import { readFile } from "node:fs/promises";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, beforeAll, expect, it } from "vitest";
import { manifestSchema } from "../src/domain.ts";
import { loadInventory } from "../src/inventory.ts";

const base = "https://hybrid-names.test/data/";
const server = setupServer(
  http.get(`${base}*`, async ({ request }) => {
    const path = new URL(request.url).pathname.slice("/data/".length);
    if (!/^(?:manifest\.json|releases\/[a-zA-Z0-9-]+\/[a-zA-Z0-9-]+\.(?:json|bin))$/u.test(path))
      return new HttpResponse(null, { status: 400 });
    return new HttpResponse(new Uint8Array(await readFile(`public/data/${path}`)));
  }),
);
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterAll(() => server.close());

it("finds Rotterdam's hybrid plane trees whether the query types x or ×", async () => {
  const manifest = manifestSchema.parse(
    JSON.parse(await readFile("public/data/manifest.json", "utf8")),
  );
  const rotterdam = manifest.datasets.find((item) => item.id === "rotterdam");
  if (rotterdam === undefined) throw new Error("Rotterdam must be published.");
  const session = await loadInventory(base, rotterdam);
  const query = { area: null, viewport: null, zoom: 11, offset: 0, limit: 5 };
  const totals = ["platanus x hispanica", "platanus × hispanica", "PLATANUS X HISPANICA"].map(
    (q) => session.query({ ...query, q }).total,
  );
  // Independent count from the corrected source decoding (PLATANUS × HISPANICA).
  expect(totals).toEqual([12654, 12654, 12654]);
  expect(session.query({ ...query, q: "platanus x hispanica" }).items[0]?.scientificName).toBe(
    "PLATANUS × HISPANICA",
  );
  // No record still carries the replacement character in its names.
  expect(session.query({ ...query, q: "�" }).total).toBe(0);
  session.dispose();
});
