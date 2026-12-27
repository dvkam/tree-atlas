import { manifestSchema, releaseSchema, datasetSchema, contains } from "./domain.ts";
import type { Bounds, Dataset, Manifest, Release, Tree } from "./domain.ts";
import { normalizeText } from "./normalize-text.ts";

export async function loadDataset(
  base: string,
  id: string,
  release: string,
  signal?: AbortSignal,
): Promise<Dataset> {
  if (!/^[a-zA-Z0-9-]+$/u.test(release)) throw new Error("Invalid release link");
  const response = await fetch(
    new URL(`releases/${release}/dataset.json`, base),
    signal ? { signal } : {},
  );
  const unavailable = "It is not published in this atlas.";
  if (!response.ok) throw new Error(unavailable);
  // A static host may answer an unknown path with its HTML page instead of 404.
  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    throw new Error(unavailable);
  }
  const dataset = datasetSchema.safeParse(parsed);
  if (!dataset.success) throw new Error(unavailable);
  if (dataset.data.id !== id || dataset.data.release !== release)
    throw new Error("It belongs to another inventory.");
  return dataset.data;
}

export async function loadManifest(base: string, signal?: AbortSignal): Promise<Manifest> {
  const response = await fetch(new URL("manifest.json", base), signal ? { signal } : {});
  if (!response.ok) throw new Error(`Catalogue unavailable (${response.status}). Try again.`);
  return manifestSchema.parse(await response.json());
}

export async function loadRelease(
  base: string,
  dataset: Dataset,
  signal?: AbortSignal,
): Promise<Release> {
  const response = await fetch(new URL(dataset.file, base), signal ? { signal } : {});
  if (!response.ok)
    throw new Error(
      `This release is unavailable (${response.status}). Reload the catalogue or try again.`,
    );
  const bytes = await response.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hash = Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, "0")).join("");
  if (hash !== dataset.sha256)
    throw new Error("The downloaded release failed its integrity check. Try again.");
  const release = releaseSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
  if (
    release.dataset !== dataset.id ||
    release.release !== dataset.release ||
    release.trees.length !== dataset.count
  )
    throw new Error("The release does not match the catalogue.");
  const ids = new Set<string>();
  for (const tree of release.trees) {
    if (
      tree.dataset !== dataset.id ||
      (tree.position !== null && !contains(dataset.bounds, tree.position)) ||
      ids.has(tree.sourceId)
    )
      throw new Error("The release contains invalid or duplicate records.");
    ids.add(tree.sourceId);
  }
  return release;
}

export function searchInventory(
  release: Release,
  area: Bounds | null,
  text: string,
): readonly Tree[] {
  const term = normalizeText(text);
  return release.trees.filter(
    (tree) =>
      (area === null || (tree.position !== null && contains(area, tree.position))) &&
      (term === "" ||
        [tree.scientificName, tree.commonName, tree.location, tree.tag, tree.sourceId].some(
          (field) => field !== null && normalizeText(field).includes(term),
        )),
  );
}

export function communityLink(release: string) {
  return new URL("data/releases/" + release + "/community.json", document.baseURI).href;
}
