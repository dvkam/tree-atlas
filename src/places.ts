import { loadDataset, loadManifest } from "./catalog.ts";
import { boundsSchema, datasetIdSchema, datasetSchema } from "./domain.ts";
import type { Dataset } from "./domain.ts";
import { positiveInt, nonemptyString, z } from "./validation.ts";

export type Place = Pick<
  Dataset,
  "id" | "city" | "country" | "count" | "release" | "sha256" | "bounds" | "viewBounds"
> & { aliases?: string[] };
export type Catalogue = { datasets: (Place | Dataset)[] };

const row = z.tuple([
  datasetIdSchema,
  nonemptyString,
  nonemptyString,
  positiveInt,
  datasetSchema.shape.release,
  datasetSchema.shape.sha256,
  boundsSchema,
  z.nullable(boundsSchema),
  z.array(nonemptyString),
]);
const indexSchema = z.array(row).check(z.minLength(1));

export function placeRow(d: Place) {
  return [
    d.id,
    d.city,
    d.country,
    d.count,
    d.release,
    d.sha256,
    d.bounds,
    d.viewBounds ?? null,
    d.aliases ?? [],
  ];
}

function matches(d: Dataset, p: Place) {
  return JSON.stringify(placeRow(d)) === JSON.stringify(placeRow({ ...p, aliases: [] }));
}

export function parsePlaces(input: unknown, initial?: Dataset): Catalogue {
  const seen = new Set<string>();
  const datasets = indexSchema
    .parse(input)
    .map(([id, city, country, count, release, sha256, bounds, view, aliases]) => {
      if (seen.has(id) || !release.startsWith(id + "-"))
        throw Error("Inconsistent inventory index");
      seen.add(id);
      const p = {
        id,
        city,
        country,
        count,
        release,
        sha256,
        bounds,
        aliases,
        ...(view ? { viewBounds: view } : {}),
      };
      return initial?.id === id && matches(initial, p) ? { ...initial, aliases } : p;
    });
  return { datasets };
}

async function json(url: URL, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw Error("Inventory index unavailable");
  return response.json() as Promise<unknown>;
}

// Fetch one descriptor alongside the index. A stale copy from a rolling deployment is
// ignored. The release archive is authoritative for subsequent selections and saved links.
export async function loadPlaces(
  base: string,
  id: Dataset["id"],
  signal: AbortSignal,
): Promise<Catalogue> {
  const initial = json(new URL("current-v1/" + id + ".json", base), signal)
    .then((data) => datasetSchema.parse(data))
    .catch(() => undefined);
  try {
    const index = await json(new URL("places-v1.json", base), signal);
    return parsePlaces(index, await initial);
  } catch {
    signal.throwIfAborted();
    return loadManifest(base, signal);
  }
}

export async function resolvePlace(base: string, p: Place, signal: AbortSignal) {
  try {
    const dataset = await loadDataset(base, p.id, p.release, signal);
    if (matches(dataset, p)) return dataset;
  } catch {
    signal.throwIfAborted();
  }
  // An incomplete archive mount must not prevent access to a matching current release.
  const full = await loadManifest(base, signal);
  const dataset = full.datasets.find((d) => d.id === p.id);
  if (!dataset || !matches(dataset, p)) throw Error("The release does not match the catalogue.");
  return dataset;
}
