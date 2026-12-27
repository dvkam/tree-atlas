import { readFileSync } from "node:fs";
import { it, expect, vi, afterEach } from "vitest";
import { manifestSchema } from "../src/domain.ts";
import { datasetIdSchema, locations } from "../src/datasets.ts";
import { loadPlaces, parsePlaces, placeRow, resolvePlace } from "../src/places.ts";

const manifest = manifestSchema.parse(
  JSON.parse(readFileSync("public/data/manifest.json", "utf8")),
);
const d = manifest.datasets[0];
if (!d) throw Error("No inventories");
type Call = (url: URL) => Promise<Response>;
const row = placeRow({ ...d, aliases: ["a local name"] });
const base = "https://atlas.test/data/";
afterEach(() => vi.unstubAllGlobals());

it("can reconstruct every displayed location, release pin and extent without labels in the JS registry", () => {
  expect(datasetIdSchema.options).toEqual(locations.map((l) => l.id));
  const rows = manifest.datasets.map(placeRow);
  expect(parsePlaces(rows).datasets.map(placeRow)).toEqual(rows);
  expect(() => parsePlaces([row, row])).toThrow("Inconsistent");
  expect(() => parsePlaces([placeRow({ ...d, release: "other-123" })])).toThrow("Inconsistent");
  expect(() => parsePlaces([placeRow({ ...d, bounds: [70, 70, 10, 10] })])).toThrow(
    "Invalid geographic bounds",
  );
});

it("starts the index and first descriptor in parallel and tolerates a stale CDN entry", async () => {
  let finish: (value: Response) => void = () => {};
  const index = new Promise<Response>((r) => {
    finish = r;
  });
  const fetch = vi.fn<Call>((url: URL) =>
    url.pathname.includes("places-v1")
      ? index
      : Promise.resolve(Response.json({ ...d, count: d.count + 1 })),
  );
  vi.stubGlobal("fetch", fetch);
  const active = loadPlaces(base, d.id, new AbortController().signal);
  expect(fetch).toHaveBeenCalledTimes(2);
  finish(Response.json([row]));
  const place = (await active).datasets[0];
  if (!place) throw Error("Missing inventory");
  expect(place).not.toHaveProperty("file");
  expect(place).toMatchObject({ aliases: ["a local name"], count: d.count });
  expect(parsePlaces([row], d).datasets[0]).toMatchObject({ ...d, aliases: ["a local name"] });
});

it("uses the immutable matching release, permits a full matching manifest and fails closed on a mixed deployment", async () => {
  const signal = new AbortController().signal;
  const place = parsePlaces([row]).datasets[0];
  if (!place) throw Error("Missing inventory");
  const fetch = vi
    .fn<Call>()
    .mockResolvedValueOnce(Response.json(d))
    .mockResolvedValueOnce(Response.json({ ...d, city: "Other" }))
    .mockResolvedValueOnce(Response.json(manifest))
    .mockResolvedValueOnce(Response.json({ ...d, sha256: "f".repeat(64) }))
    .mockResolvedValueOnce(
      Response.json({ ...manifest, datasets: [{ ...d, release: "different" }] }),
    );
  vi.stubGlobal("fetch", fetch);
  expect(await resolvePlace(base, place, signal)).toEqual(d);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(await resolvePlace(base, place, signal)).toEqual(d);
  await expect(resolvePlace(base, place, signal)).rejects.toThrow("match");
});

it("allows a pre-index origin and never retries a cancelled request", async () => {
  const fetch = vi.fn<Call>(async (url: URL) =>
    url.pathname.endsWith("/manifest.json")
      ? Response.json(manifest)
      : new Response("absent", { status: 404 }),
  );
  vi.stubGlobal("fetch", fetch);
  expect(await loadPlaces(base, d.id, new AbortController().signal)).toEqual(manifest);
  fetch.mockClear();
  await expect(loadPlaces(base, d.id, AbortSignal.abort())).rejects.toThrow(/abort/iu);
  expect(fetch).toHaveBeenCalledTimes(2);
});
