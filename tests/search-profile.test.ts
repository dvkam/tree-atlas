import { readFile } from "node:fs/promises";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, beforeAll, expect, it } from "vitest";
import { manifestSchema } from "../src/domain.ts";
import { loadInventory } from "../src/inventory.ts";

const base = "https://search-profile.test/data/";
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

it("offers search examples that find records in the release they describe", async () => {
  const manifest = manifestSchema.parse(
    JSON.parse(await readFile("public/data/manifest.json", "utf8")),
  );
  const query = { area: null, viewport: null, zoom: 11, offset: 0, limit: 1 };
  const seen: Record<string, unknown> = {};
  const found: { id: string; example: string; total: number }[] = [];
  for (const id of ["vienna", "porto", "amsterdam"]) {
    const dataset = manifest.datasets.find((item) => item.id === id);
    if (dataset === undefined) throw new Error(`${id} must be published.`);
    const session = await loadInventory(base, dataset);
    const profile = session.profile;
    if (profile === undefined) throw new Error("The session must describe its search.");
    seen[id] = profile;
    for (const field of ["species", "location"] as const) {
      const example = profile[field].example;
      if (example !== null)
        found.push({ id, example, total: session.query({ ...query, q: example }).total });
    }
    session.dispose();
  }
  // Vienna and Amsterdam give a species and a place, Porto a species only.
  expect(found).toHaveLength(5);
  expect(found.filter((item) => item.total === 0)).toEqual([]);
  // Porto publishes no place names (issue #17), so the help must not offer streets there.
  expect(seen["porto"]).toMatchObject({ location: { records: 0, example: null } });
  expect(seen["vienna"]).toMatchObject({
    species: { example: "Acer platanoides" },
    location: { example: "Hauptallee" },
  });
});
