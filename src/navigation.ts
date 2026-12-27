import { useSyncExternalStore } from "react";
import { boundsSchema, datasetIdSchema } from "./domain.ts";
import type { Bounds, DatasetId } from "./domain.ts";

export const maxQueryLength = 160;
export const defaultCity: DatasetId = "vienna";
const releasePattern = /^[a-zA-Z0-9-]+$/u;
const viewKeys = ["city", "q", "area", "tree", "release", "canopy"] as const;

export type ViewState = {
  city: DatasetId;
  q: string;
  area: Bounds | null;
  tree: string | null;
  release: string | null;
  canopy: boolean;
};
/** Values a link supplied but the atlas could not read. Absent parameters are not listed. */
export type InvalidLink = Partial<Record<"city" | "release" | "area" | "tree", string>>;
export type ParsedView = {
  view: ViewState;
  invalid: InvalidLink;
  /** True when a valid value was spelled differently, e.g. `city=VIENNA`. */
  canonical: boolean;
};

const cities = new Map<string, DatasetId>(datasetIdSchema.options.map((id) => [id, id]));
function knownCity(value: string): DatasetId | undefined {
  const lower = value.toLowerCase();
  return cities.get(lower);
}
/** Splits `dataset:sourceId`; returns null unless the dataset is a registered inventory. */
export function treeDataset(tree: string): DatasetId | null {
  const at = tree.indexOf(":");
  if (at <= 0 || at === tree.length - 1) return null;
  const prefix = tree.slice(0, at);
  return cities.get(prefix) ?? null;
}

/** The inventory a release identifier belongs to (`<inventory>-<hash>`), if registered. */
export function releaseDataset(release: string): DatasetId | null {
  const at = release.indexOf("-");
  return at > 0 ? (cities.get(release.slice(0, at)) ?? null) : null;
}

export function parseView(raw: Record<string, unknown>): ParsedView {
  const invalid: InvalidLink = {};
  let canonical = true;
  const text = (key: (typeof viewKeys)[number]) => {
    const value = raw[key];
    return typeof value === "string" && value !== "" ? value : null;
  };

  const cityText = text("city");
  let city = defaultCity;
  if (cityText !== null) {
    const known = knownCity(cityText);
    if (known === undefined) invalid.city = cityText;
    else {
      city = known;
      canonical &&= known === cityText;
    }
  }

  let area: Bounds | null = null;
  const areaText = text("area");
  if (areaText !== null) {
    const parsed = boundsSchema.safeParse(areaText.split(",").map(Number));
    if (parsed.success) area = parsed.data;
    else invalid.area = areaText;
  }

  let tree: string | null = null;
  const treeText = text("tree");
  if (treeText !== null) {
    if (treeText.length <= 200 && treeDataset(treeText) !== null) tree = treeText;
    else invalid.tree = treeText;
  }

  let release: string | null = null;
  const releaseText = text("release");
  if (releaseText !== null) {
    if (releasePattern.test(releaseText)) release = releaseText;
    else invalid.release = releaseText;
  }

  const q = text("q") ?? "";
  return {
    view: {
      city,
      q: q.slice(0, maxQueryLength),
      area,
      tree,
      release,
      canopy: raw["canopy"] === "1",
    },
    invalid,
    canonical: canonical && q.length <= maxQueryLength,
  };
}

export function viewParams(view: ViewState): Record<string, string> {
  const params: Record<string, string> = { city: view.city };
  if (view.q !== "") params["q"] = view.q;
  if (view.area !== null) params["area"] = view.area.join(",");
  if (view.tree !== null) params["tree"] = view.tree;
  if (view.release !== null) params["release"] = view.release;
  if (view.canopy) params["canopy"] = "1";
  return params;
}

/** Keeps the link's own text for the known parameters, so invalid values can be explained. */
export function linkParams(raw: Record<string, unknown>): Record<string, string> {
  const params: Record<string, string> = {};
  for (const key of viewKeys) {
    const value = raw[key];
    if (typeof value === "string") params[key] = value;
  }
  return params;
}

export type Navigate = (view: ViewState, options?: { replace?: boolean }) => Promise<void>;

// The atlas has one document. Back and Forward fire popstate. Local pushes
// only notify subscribers to the query, so they cannot trigger focus restoration.
const listeners = new Set<() => void>();
function subscribe(notify: () => void) {
  listeners.add(notify);
  window.addEventListener("popstate", notify);
  return () => {
    listeners.delete(notify);
    window.removeEventListener("popstate", notify);
  };
}
const search = () => window.location.search;
const navigate: Navigate = async (next, options) => {
  const url = new URL(window.location.href);
  url.search = new URLSearchParams(viewParams(next)).toString();
  if (url.href === window.location.href) return;
  if (options?.replace) window.history.replaceState(window.history.state, "", url);
  else window.history.pushState(null, "", url);
  for (const notify of listeners) notify();
};

export function useView(): [ViewState, Navigate, InvalidLink, boolean] {
  const query = useSyncExternalStore(subscribe, search);
  const raw = linkParams(Object.fromEntries(new URLSearchParams(query)));
  const { view, invalid, canonical } = parseView(raw);
  return [view, navigate, invalid, canonical];
}
