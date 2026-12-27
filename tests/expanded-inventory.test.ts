import { readFile } from "node:fs/promises";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { manifestSchema } from "../src/domain.ts";
import type { DatasetId } from "../src/domain.ts";
import { loadInventory } from "../src/inventory.ts";
import type { InventoryQuery } from "../src/index-format.ts";

const base = "https://expanded-inventory.test/data/";
const server = setupServer(
  http.get(`${base}*`, async ({ request }) => {
    const path = new URL(request.url).pathname.slice("/data/".length);
    if (!/^releases\/[a-zA-Z0-9-]+\/[a-zA-Z0-9-]+\.(?:json|bin)$/u.test(path))
      return new HttpResponse(null, { status: 400 });
    try {
      return new HttpResponse(new Uint8Array(await readFile(`public/data/${path}`)));
    } catch {
      return new HttpResponse(null, { status: 404 });
    }
  }),
);
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterAll(() => server.close());

// Independent references from the complete official acquisitions, before publication.
// These deliberately do not derive expectations from the manifest or generated indexes.
const audited = [
  ["seoul", 287636, 287635],
  ["taipei", 3874, 3873],
  ["taoyuan", 595, 595],
  ["hachioji", 12638, 12638, "study"],
  ["machida", 5298, 5298, "study"],
  ["hyderabad", 753, 398, "study"],
  ["bengaluru", 2732, 2730, "study"],
  ["chennai", 516, 515, "study"],
  ["mumbai", 1460, 1460, "study"],
  ["pune", 1786, 1786, "study"],
  ["saguenay", 28241, 28241],
  ["repentigny", 260932, 260932],
  ["bloomington", 31137, 31137],
  ["providence", 27250, 27250],
  ["winnipeg", 310005, 310005],
  ["rosario", 220696, 220696],
  ["sanjosedemayo", 10882, 10201],
  ["bogota", 214, 214],
  ["ladorada", 13683, 13683],
  ["pereira", 45308, 45306],
  ["reykjavik", 38, 38],
  ["bratislava", 302439, 302438],
  ["prague", 195, 195],
  ["namur", 12261, 12261],
  ["neuss", 72352, 72303],
  ["dortmund", 155592, 155592],
  ["linz", 27004, 27004],
  ["grenoble", 31670, 31669],
  ["vejle", 11206, 11206],
  ["mulhouse", 32780, 32780],
  ["southdublin", 68218, 6136],
  ["dunlaoghaire", 16235, 16235],
  ["buenosaires", 370180, 354838],
  ["vancouver", 184468, 184468],
  ["bucaramanga", 30120, 30120],
  ["cambridge", 43527, 43527],
  ["sanfrancisco", 144783, 139030],
  ["riga", 1345, 1345],
  ["boston", 55227, 55227],
  ["quebec", 160694, 160694],
  ["tokyo", 144183, 144183],
  ["nyc", 1131464, 1131464],
  ["lacounty", 196623, 196623],
  ["nottingham", 45810, 45810],
  ["copenhagen", 20747, 20747],
  ["helsinki", 68312, 68312],
  ["liege", 28473, 28473],
  ["eindhoven", 128034, 128034],
  ["arnhem", 47423, 47423],
  ["leipzig", 187989, 187989],
  ["berlin", 962545, 962545],
  ["rostock", 70590, 70590],
  ["luxembourgnational", 238, 238],
  ["nantes", 124583, 124583],
  ["ghent", 68240, 68240],
  ["delft", 36763, 36763],
  ["utrecht", 162653, 162653],
  ["cologne", 108071, 108071],
  ["antwerp", 135017, 135017],
  ["rotterdam", 199295, 199295],
  ["brussels", 4789, 4789],
  ["frankfurt", 163569, 163566],
  ["basel", 32435, 32435],
  ["bologna", 87285, 87285],
  ["strasbourg", 83399, 83398],
  ["bordeaux", 84718, 84718],
  ["rennes", 192000, 192000],
  ["cascais", 37944, 37944],
  ["toulouse", 124214, 124214],
  ["montpellier", 60882, 60882],
  ["bern", 23984, 23984],
  ["valencia", 157649, 157649],
  ["barcelona", 222476, 222476],
  ["lyon", 112425, 112425],
  ["lisbon", 80957, 80957],
  ["turin", 105476, 105476],
  ["madrid", 799110, 799110],
  ["paris", 220112, 220112],
  ["florence", 82269, 82269],
  ["milan", 247779, 247779],
] as const satisfies readonly (readonly [DatasetId, number, number, "study"?])[];
const world: InventoryQuery = {
  q: "",
  area: null,
  viewport: [-180, -90, 180, 90],
  zoom: 0,
  offset: 0,
  limit: 30,
};

describe("expanded published catalogue conformance", () => {
  for (const [id, count, locatedCount, scope = "full"] of audited) {
    it(`${id}: all records remain searchable, paginated and mapped without losing counts`, async () => {
      const manifest = manifestSchema.parse(
        JSON.parse(await readFile("public/data/manifest.json", "utf8")),
      );
      const dataset = manifest.datasets.find((item) => item.id === id);
      if (!dataset) throw new Error(`Missing published inventory: ${id}`);
      expect(dataset.scope).toBe(scope);
      expect(dataset.count).toBe(count);
      expect(dataset.locatedCount).toBe(locatedCount);
      const catalogue = await loadInventory(base, dataset);
      try {
        // Text results must include the whole release even before geometry is ready.
        expect(catalogue.query(world).total).toBe(count);
        await catalogue.spatialReady;
        const firstPage = catalogue.query(world);
        expect(firstPage.total).toBe(count);
        expect(firstPage.items).toHaveLength(30);
        const secondPage = catalogue.query({ ...world, offset: 30 });
        expect(
          new Set([...firstPage.items, ...secondPage.items].map((item) => item.sourceId)).size,
        ).toBe(Math.min(60, count));
        const lastPage = catalogue.query({ ...world, offset: count - 1 });
        expect(lastPage.items).toHaveLength(1);
        expect(catalogue.query({ ...world, offset: count }).items).toHaveLength(0);
        const first = firstPage.items[0];
        const last = lastPage.items[0];
        if (!first || !last) throw new Error("Missing endpoint record");
        expect(first.sourceId).not.toBe(last.sourceId);
        for (const summary of [first, last]) {
          const detail = await catalogue.detail(summary.sourceId);
          expect(detail?.sourceId).toBe(summary.sourceId);
          expect(detail?.position).toEqual(summary.position);
          const match = catalogue.query({ ...world, q: summary.sourceId });
          expect(match.total).toBeGreaterThan(0);
        }
        expect(firstPage.markers.length).toBeLessThanOrEqual(1000);
        expect(
          firstPage.markers.reduce(
            (total, marker) => total + (marker.kind === "cluster" ? marker.count : 1),
            0,
          ),
        ).toBe(locatedCount);
      } finally {
        catalogue.dispose();
      }
    }, 90_000);
  }
});

it("filters by publisher community rather than street or a similar name, including prior to geometry", async () => {
  const manifest = manifestSchema.parse(
    JSON.parse(await readFile("public/data/manifest.json", "utf8")),
  );
  const county = manifest.datasets.find((d) => d.id === "lacounty");
  if (!county) throw new Error("Missing LA County");
  const catalogue = await loadInventory(base, county);
  try {
    const exact = { ...world, q: "Community: Los Angeles" };
    expect(catalogue.query(exact).total).toBe(2);
    await catalogue.spatialReady;
    expect(catalogue.query(exact).total).toBe(2);
    expect(catalogue.query({ ...world, q: "LOS ANGELES" }).total).toBe(13645);
    expect(catalogue.query({ ...world, q: "community: whittier" }).total).toBe(676);
    expect(catalogue.query({ ...world, q: "community: ittier" }).total).toBe(0);
  } finally {
    catalogue.dispose();
  }
}, 30000);

// Source records captured before packing, including opaque and park-qualified keys.
it.each([
  ["saguenay", "72659:park:1", "parc des veterans", -71.18233702182819, 48.42920327649498],
  ["saguenay", "72659:park:2", "parc de la coulee joule", -71.18233702182819, 48.42920327649498],
  ["repentigny", "100648", "erable de norvege", -73.47039, 45.75288],
  ["bloomington", "24368", "honeylocust", -86.523538768698, 39.17535991068],
  ["providence", "row-ux3c-2cxc_mv9s", "metropolitan rd", -71.45214670730408, 41.8365405522219],
  ["winnipeg", "296729", "siberian elm", -97.12795738057504, 49.93649179942883],
] as const)(
  "%s record %s retains its search label and full-precision position",
  async (id, key, q, x, y) => {
    const manifest = manifestSchema.parse(
      JSON.parse(await readFile("public/data/manifest.json", "utf8")),
    );
    const dataset = manifest.datasets.find((item) => item.id === id);
    if (!dataset) throw new Error("Missing inventory " + id);
    const catalogue = await loadInventory(base, dataset);
    try {
      await catalogue.spatialReady;
      const result = catalogue.query({
        ...world,
        q,
        area: [x - 0.00001, y - 0.00001, x + 0.00001, y + 0.00001],
      });
      expect(result.items.map((item) => item.sourceId)).toContain(key);
      const detail = await catalogue.detail(key);
      expect(detail?.position).toEqual([x, y]);
    } finally {
      catalogue.dispose();
    }
  },
  30000,
);

it("Rosario keeps all 388 records at the shared Calle Real location, including filtered pages", async () => {
  const manifest = manifestSchema.parse(
    JSON.parse(await readFile("public/data/manifest.json", "utf8")),
  );
  const rosario = manifest.datasets.find((d) => d.id === "rosario");
  if (!rosario) throw Error("Missing Rosario census");
  const catalogue = await loadInventory(base, rosario);
  try {
    await catalogue.spatialReady;
    const x = -60.7647378831256;
    const y = -32.9191875493185;
    const query: InventoryQuery = {
      ...world,
      area: [x - 1e-8, y - 1e-8, x + 1e-8, y + 1e-8],
      zoom: 19,
    };
    const first = catalogue.query(query);
    expect(first.total).toBe(388);
    expect(first.markers).toMatchObject([{ kind: "cluster", count: 388, members: true }]);
    expect(first.items[0]?.sourceId).toBe("88399");
    const last = catalogue.query({ ...query, offset: 387 });
    expect(last.items.map((t) => t.sourceId)).toEqual(["88786"]);
    expect(catalogue.query({ ...query, q: "olmo" }).total).toBe(172);
    expect(catalogue.query({ ...query, q: "álamo" }).total).toBe(72);
  } finally {
    catalogue.dispose();
  }
}, 30_000);

// Publisher IDs and coordinates from the five city exports. Include a repeated
// Neuss tag and the Reykjavík selection, which only has 38 records.
it.each([
  ["prague", "53469", "na cibulkach", 14.350659010824158, 50.064582759373515, 195],
  ["reykjavik", "166128", "thingvidir", -21.85321457637174, 64.12697993357166, 38],
  ["namur", "11442", "rue van opre", 4.8712471601, 50.4575674238, 12261],
  ["neuss", "172833:2", "rosengarten", 6.694867014884939, 51.19234537064438, 72352],
  ["dortmund", "00008100:000a0000", "wickede dorf", 7.603687360233009, 51.53386185714599, 155592],
] as const)(
  "%s retains native labels and positions for %s",
  async (id, key, q, x, y, count) => {
    const manifest = manifestSchema.parse(
      JSON.parse(await readFile("public/data/manifest.json", "utf8")),
    );
    const dataset = manifest.datasets.find((item) => item.id === id);
    if (!dataset) throw Error("Missing inventory " + id);
    const catalogue = await loadInventory(base, dataset);
    try {
      await catalogue.spatialReady;
      expect(catalogue.query(world).total).toBe(count);
      const hits = catalogue.query({
        ...world,
        q,
        area: [x - 0.00001, y - 0.00001, x + 0.00001, y + 0.00001],
      });
      expect(hits.items.map((r) => r.sourceId)).toContain(key);
      expect((await catalogue.detail(key))?.position).toEqual([x, y]);
    } finally {
      catalogue.dispose();
    }
  },
  30000,
);
