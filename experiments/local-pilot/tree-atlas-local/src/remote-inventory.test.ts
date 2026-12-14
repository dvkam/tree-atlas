import { createHash } from "node:crypto";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import type { Dataset } from "./domain.ts";
import { createRemoteInventorySession } from "./remote-inventory.ts";

const base = "https://atlas.test/api/";
const fingerprint = "a".repeat(64);
const queryRequestSchema = z.object({
  q: z.string(),
  area: z.array(z.number()).nullable(),
  viewport: z.array(z.number()),
  zoom: z.number(),
  offset: z.number(),
  limit: z.number(),
  requestKey: z.string(),
  includeMarkers: z.boolean().optional(),
});
type QueryRequestBody = z.infer<typeof queryRequestSchema>;
function queryKeyFor(body: QueryRequestBody): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        "tree-atlas-search-release-v1",
        dataset.id,
        dataset.release,
        body.q.trim().toLowerCase(),
        body.area,
        body.viewport,
        body.zoom,
        body.offset,
        body.limit,
      ]),
    )
    .digest("hex");
}

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const dataset: Dataset = {
  id: "vienna",
  city: "Vienna",
  country: "Austria",
  center: [16.37, 48.21],
  bounds: [16.18, 48.11, 16.58, 48.32],
  release: "vienna-test",
  file: "releases/vienna-test/vienna.json",
  sha256: "c".repeat(64),
  count: 2,
  fetchedAt: "2026-10-26T00:00:00.000Z",
  sourceUrl: "https://example.test/source",
  attribution: "Fixture",
  license: "test",
  licenseUrl: "https://example.test/license",
  coverage: "Test fixture",
};

const tree1 = {
  dataset: "vienna" as const,
  sourceId: "1",
  position: [16.37, 48.21] as [number, number],
  tag: "1",
  scientificName: "Acer campestre",
  commonName: "Feldahorn",
  location: "Kegelgasse",
};
const tree2 = {
  dataset: "vienna" as const,
  sourceId: "2",
  position: [16.38, 48.22] as [number, number],
  tag: "2",
  scientificName: "Tilia cordata",
  commonName: "Winterlinde",
  location: "Ringstrasse",
};
const markers = [
  { kind: "tree" as const, tree: tree1 },
  { kind: "tree" as const, tree: tree2 },
];

describe("remote inventory query marker caching", () => {
  it("omits markers on subsequent pages of the same query scope and refreshes when scope changes", async () => {
    const received: QueryRequestBody[] = [];
    let attempt = 0;
    server.use(
      http.post(`${base}attempt`, () =>
        HttpResponse.json({ id: `${"0".repeat(31)}${++attempt}-${"f".repeat(16)}` }),
      ),
      http.post(`${base}v1/query`, async ({ request }) => {
        const body = queryRequestSchema.parse(await request.json());
        received.push(body);
        const includeMarkers = body.includeMarkers !== false;
        return HttpResponse.json({
          contractVersion: "1.0.0",
          dataset: dataset.id,
          release: dataset.release,
          releaseFingerprint: fingerprint,
          queryKey: queryKeyFor(body),
          requestKey: body.requestKey,
          total: 2,
          locatedTotal: 2,
          viewportLocatedTotal: 2,
          representedLocatedCount: 2,
          items: [body.offset === 0 ? tree1 : tree2],
          ...(includeMarkers ? { markers } : {}),
          mapAggregated: false,
          spatialReady: true,
        });
      }),
    );

    const session = await createRemoteInventorySession({
      base,
      dataset,
      releaseFingerprint: fingerprint,
      normalizeText: (value) => value.trim().toLowerCase(),
    });
    const baseQuery = {
      q: "",
      area: null,
      viewport: dataset.bounds,
      zoom: 12,
      offset: 0,
      limit: 1,
    };

    const page1 = await session.query(baseQuery);
    expect(received[0]?.includeMarkers).toBeUndefined();
    expect(page1.markers).toEqual(markers);
    expect(page1.items.map((item) => item.sourceId)).toEqual(["1"]);

    const page2 = await session.query({ ...baseQuery, offset: 1 });
    expect(received[1]?.includeMarkers).toBe(false);
    expect(page2.markers).toEqual(markers);
    expect(page2.items.map((item) => item.sourceId)).toEqual(["2"]);

    const searched = await session.query({ ...baseQuery, q: "acer", offset: 0 });
    expect(received[2]?.includeMarkers).toBeUndefined();
    expect(searched.markers).toEqual(markers);

    session.dispose();
  });

  it("rejects omitted markers when summary counts diverge from cached summary", async () => {
    let attempt = 0;
    let call = 0;
    server.use(
      http.post(`${base}attempt`, () =>
        HttpResponse.json({ id: `${"1".repeat(31)}${++attempt}-${"e".repeat(16)}` }),
      ),
      http.post(`${base}v1/query`, async ({ request }) => {
        const body = queryRequestSchema.parse(await request.json());
        call++;
        return HttpResponse.json({
          contractVersion: "1.0.0",
          dataset: dataset.id,
          release: dataset.release,
          releaseFingerprint: fingerprint,
          queryKey: queryKeyFor(body),
          requestKey: body.requestKey,
          total: call === 1 ? 2 : 1,
          locatedTotal: call === 1 ? 2 : 1,
          viewportLocatedTotal: call === 1 ? 2 : 1,
          representedLocatedCount: call === 1 ? 2 : 1,
          items: call === 1 ? [tree1] : [],
          ...(call === 1 ? { markers } : {}),
          mapAggregated: false,
          spatialReady: true,
        });
      }),
    );

    const session = await createRemoteInventorySession({
      base,
      dataset,
      releaseFingerprint: fingerprint,
      normalizeText: (value) => value.trim().toLowerCase(),
    });
    const baseQuery = {
      q: "",
      area: null,
      viewport: dataset.bounds,
      zoom: 12,
      offset: 0,
      limit: 1,
    };

    await session.query(baseQuery);
    await expect(session.query({ ...baseQuery, offset: 1 })).rejects.toThrow(
      "The local API returned inconsistent summary counts across pages.",
    );
    session.dispose();
  });
});
