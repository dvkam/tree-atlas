import { createContext, useContext } from "react";
import { z } from "zod";
import { boundsSchema, datasetIdSchema, positionSchema } from "./domain.ts";
import type { Bounds, DatasetId, Position, Tree } from "./domain.ts";
import type { MapItem, Summary } from "./index-format.ts";
import type { ViewState } from "./navigation.ts";
import type { OfflinePackStatus, OfflineProgress } from "./offline-store.ts";
import type { Activation } from "./trigger-motion.ts";

export type AtlasMode = "api" | "offline";

export type AtlasPhase =
  | "loading"
  | "error"
  | "unavailable_city"
  | "unavailable_release"
  | "missing_fingerprint"
  | "ready"
  | "fatal";

export const searchChoiceInputSchema = z.union([
  z.object({ kind: z.literal("city"), city: datasetIdSchema }),
  z.object({ kind: z.literal("term"), text: z.string().max(500) }),
  z.object({ kind: z.literal("submit"), text: z.string().max(500) }),
  z.object({ index: z.number().int().nonnegative() }),
]);
export type SearchChoiceInput = z.infer<typeof searchChoiceInputSchema>;

export const ATLAS_ACTION_SCHEMAS = {
  "app.reload": z.object({ type: z.literal("app.reload") }),
  "app.resetHome": z.object({ type: z.literal("app.resetHome") }),
  "catalogue.retry": z.object({ type: z.literal("catalogue.retry") }),
  "release.openFrozen": z.object({ type: z.literal("release.openFrozen") }),
  "city.select": z.object({ type: z.literal("city.select"), city: datasetIdSchema }),
  "mode.set": z.object({ type: z.literal("mode.set"), mode: z.enum(["api", "offline"]) }),
  "offline.downloadCity": z.object({ type: z.literal("offline.downloadCity") }),
  "offline.cancelDownload": z.object({ type: z.literal("offline.cancelDownload") }),
  "search.setDraft": z.object({ type: z.literal("search.setDraft"), text: z.string().max(500) }),
  "search.openSuggestions": z.object({ type: z.literal("search.openSuggestions") }),
  "search.closeSuggestions": z.object({ type: z.literal("search.closeSuggestions") }),
  "search.moveHighlight": z.object({
    type: z.literal("search.moveHighlight"),
    direction: z.enum(["next", "previous"]),
  }),
  "search.highlightChoice": z.object({
    type: z.literal("search.highlightChoice"),
    key: z.string().nullable(),
  }),
  "search.choose": z.object({
    type: z.literal("search.choose"),
    choice: searchChoiceInputSchema,
  }),
  "search.submit": z.object({
    type: z.literal("search.submit"),
    query: z.string().max(500).optional(),
  }),
  "location.nearMe": z.object({
    type: z.literal("location.nearMe"),
    position: positionSchema.optional(),
  }),
  "canopy.set": z.object({ type: z.literal("canopy.set"), enabled: z.boolean() }),
  "session.retry": z.object({ type: z.literal("session.retry") }),
  "results.retry": z.object({ type: z.literal("results.retry") }),
  "results.setPage": z.object({
    type: z.literal("results.setPage"),
    offset: z.number().int().nonnegative(),
  }),
  "results.nextPage": z.object({ type: z.literal("results.nextPage") }),
  "results.previousPage": z.object({ type: z.literal("results.previousPage") }),
  "filters.clear": z.object({ type: z.literal("filters.clear") }),
  "tree.select": z.object({
    type: z.literal("tree.select"),
    treeKey: z.string().min(1).max(200),
  }),
  "detail.close": z.object({ type: z.literal("detail.close") }),
  "detail.retry": z.object({ type: z.literal("detail.retry") }),
  "detail.saveOffline": z.object({ type: z.literal("detail.saveOffline") }),
  "cluster.open": z.object({
    type: z.literal("cluster.open"),
    clusterId: z.union([z.string().min(1), z.number().int().nonnegative()]),
  }),
  "cluster.close": z.object({ type: z.literal("cluster.close") }),
  "cluster.setPage": z.object({
    type: z.literal("cluster.setPage"),
    offset: z.number().int().nonnegative(),
  }),
  "cluster.nextPage": z.object({ type: z.literal("cluster.nextPage") }),
  "cluster.previousPage": z.object({ type: z.literal("cluster.previousPage") }),
  "map.zoomIn": z.object({ type: z.literal("map.zoomIn") }),
  "map.zoomOut": z.object({ type: z.literal("map.zoomOut") }),
  "map.setViewport": z.object({
    type: z.literal("map.setViewport"),
    bounds: boundsSchema,
    zoom: z.number().min(0).max(19).optional(),
  }),
  "map.setCenterZoom": z.object({
    type: z.literal("map.setCenterZoom"),
    center: positionSchema,
    zoom: z.number().min(0).max(19),
  }),
  "map.searchThisArea": z.object({ type: z.literal("map.searchThisArea") }),
  "map.setArea": z.object({ type: z.literal("map.setArea"), area: boundsSchema.nullable() }),
} as const;

export const atlasActionSchema = z.discriminatedUnion("type", [
  ATLAS_ACTION_SCHEMAS["app.reload"],
  ATLAS_ACTION_SCHEMAS["app.resetHome"],
  ATLAS_ACTION_SCHEMAS["catalogue.retry"],
  ATLAS_ACTION_SCHEMAS["release.openFrozen"],
  ATLAS_ACTION_SCHEMAS["city.select"],
  ATLAS_ACTION_SCHEMAS["mode.set"],
  ATLAS_ACTION_SCHEMAS["offline.downloadCity"],
  ATLAS_ACTION_SCHEMAS["offline.cancelDownload"],
  ATLAS_ACTION_SCHEMAS["search.setDraft"],
  ATLAS_ACTION_SCHEMAS["search.openSuggestions"],
  ATLAS_ACTION_SCHEMAS["search.closeSuggestions"],
  ATLAS_ACTION_SCHEMAS["search.moveHighlight"],
  ATLAS_ACTION_SCHEMAS["search.highlightChoice"],
  ATLAS_ACTION_SCHEMAS["search.choose"],
  ATLAS_ACTION_SCHEMAS["search.submit"],
  ATLAS_ACTION_SCHEMAS["location.nearMe"],
  ATLAS_ACTION_SCHEMAS["canopy.set"],
  ATLAS_ACTION_SCHEMAS["session.retry"],
  ATLAS_ACTION_SCHEMAS["results.retry"],
  ATLAS_ACTION_SCHEMAS["results.setPage"],
  ATLAS_ACTION_SCHEMAS["results.nextPage"],
  ATLAS_ACTION_SCHEMAS["results.previousPage"],
  ATLAS_ACTION_SCHEMAS["filters.clear"],
  ATLAS_ACTION_SCHEMAS["tree.select"],
  ATLAS_ACTION_SCHEMAS["detail.close"],
  ATLAS_ACTION_SCHEMAS["detail.retry"],
  ATLAS_ACTION_SCHEMAS["detail.saveOffline"],
  ATLAS_ACTION_SCHEMAS["cluster.open"],
  ATLAS_ACTION_SCHEMAS["cluster.close"],
  ATLAS_ACTION_SCHEMAS["cluster.setPage"],
  ATLAS_ACTION_SCHEMAS["cluster.nextPage"],
  ATLAS_ACTION_SCHEMAS["cluster.previousPage"],
  ATLAS_ACTION_SCHEMAS["map.zoomIn"],
  ATLAS_ACTION_SCHEMAS["map.zoomOut"],
  ATLAS_ACTION_SCHEMAS["map.setViewport"],
  ATLAS_ACTION_SCHEMAS["map.setCenterZoom"],
  ATLAS_ACTION_SCHEMAS["map.searchThisArea"],
  ATLAS_ACTION_SCHEMAS["map.setArea"],
]);

export type AtlasAction = z.infer<typeof atlasActionSchema>;
export type AtlasActionType = AtlasAction["type"];
export type AtlasActionByType<T extends AtlasActionType> = Extract<AtlasAction, { type: T }>;

export const ATLAS_ACTION_SUMMARIES: Readonly<Record<AtlasActionType, string>> = {
  "app.reload": "Reload the Tree Atlas application.",
  "app.resetHome": "Return to the default Tree Atlas home view.",
  "catalogue.retry": "Retry loading the local inventory catalogue.",
  "release.openFrozen": "Switch from an unavailable saved release to the frozen pilot release.",
  "city.select": "Switch to one of the available city inventories.",
  "mode.set": "Switch between the local Carbon API and the downloaded offline city pack.",
  "offline.downloadCity": "Download and verify the current city inventory for offline use.",
  "offline.cancelDownload": "Cancel an in-progress offline city download.",
  "search.setDraft": "Set the current draft text in the search combobox.",
  "search.openSuggestions": "Open the search suggestions listbox.",
  "search.closeSuggestions": "Dismiss the search suggestions listbox.",
  "search.moveHighlight": "Move the active suggestion highlight forward or backward.",
  "search.highlightChoice": "Set or clear the highlighted search suggestion key.",
  "search.choose": "Activate a specific search suggestion by value or index.",
  "search.submit": "Submit the current search draft or an explicit query.",
  "location.nearMe": "Center and filter the inventory around the user or a supplied coordinate.",
  "canopy.set": "Enable or disable the Copernicus canopy overlay (online API mode only).",
  "session.retry": "Retry initializing the active inventory session.",
  "results.retry": "Retry the active inventory search query.",
  "results.setPage": "Jump to a specific result list offset.",
  "results.nextPage": "Advance to the next page of search results.",
  "results.previousPage": "Return to the previous page of search results.",
  "filters.clear": "Clear the active search query, map area filter, and tree selection.",
  "tree.select": "Select a tree record and open its detail panel.",
  "detail.close": "Close the selected tree detail panel.",
  "detail.retry": "Retry loading the selected tree detail record.",
  "detail.saveOffline": "Save the currently displayed tree detail record for offline use.",
  "cluster.open": "Open a map cluster and load its member records.",
  "cluster.close": "Close the cluster member records panel.",
  "cluster.setPage": "Jump to a specific offset in the open cluster member list.",
  "cluster.nextPage": "Advance to the next page of open cluster members.",
  "cluster.previousPage": "Return to the previous page of open cluster members.",
  "map.zoomIn": "Zoom the interactive map in by one level.",
  "map.zoomOut": "Zoom the interactive map out by one level.",
  "map.setViewport": "Fit the interactive map to geographic bounds (and optional zoom).",
  "map.setCenterZoom": "Move the interactive map to a center coordinate and zoom level.",
  "map.searchThisArea": "Filter search results to the map's current visible viewport bounds.",
  "map.setArea": "Set or clear the geographic area filter directly.",
};

export const ATLAS_ACTION_TYPES = [
  "app.reload",
  "app.resetHome",
  "catalogue.retry",
  "release.openFrozen",
  "city.select",
  "mode.set",
  "offline.downloadCity",
  "offline.cancelDownload",
  "search.setDraft",
  "search.openSuggestions",
  "search.closeSuggestions",
  "search.moveHighlight",
  "search.highlightChoice",
  "search.choose",
  "search.submit",
  "location.nearMe",
  "canopy.set",
  "session.retry",
  "results.retry",
  "results.setPage",
  "results.nextPage",
  "results.previousPage",
  "filters.clear",
  "tree.select",
  "detail.close",
  "detail.retry",
  "detail.saveOffline",
  "cluster.open",
  "cluster.close",
  "cluster.setPage",
  "cluster.nextPage",
  "cluster.previousPage",
  "map.zoomIn",
  "map.zoomOut",
  "map.setViewport",
  "map.setCenterZoom",
  "map.searchThisArea",
  "map.setArea",
] as const satisfies readonly AtlasActionType[];

export type AtlasActionDescription = {
  type: AtlasActionType;
  summary: string;
  inputSchema: Record<string, unknown>;
};

export type DatasetSnapshot = {
  id: DatasetId;
  city: string;
  country: string;
  release: string;
  count: number;
  bounds: Bounds;
  viewBounds: Bounds | null;
};

export type SearchChoiceSnapshot =
  | { key: string; kind: "city"; city: DatasetId; label: string; country: string }
  | { key: string; kind: "term"; text: string; label: string }
  | { key: string; kind: "submit"; text: string; label: string };

export type SearchSnapshot = {
  draft: string;
  open: boolean;
  expanded: boolean;
  highlight: string | null;
  activeChoiceIndex: number;
  choices: readonly SearchChoiceSnapshot[];
};

export type ResultsSnapshot = {
  status: "idle" | "loading" | "ready" | "error";
  offset: number;
  limit: number;
  total: number | null;
  locatedTotal: number | null;
  viewportLocatedTotal: number | null;
  items: readonly Summary[];
  markersCount: number;
  mapAggregated: boolean;
  error: string | null;
};

export type DetailSnapshot = {
  selectedId: string | null;
  status: "idle" | "loading" | "ready" | "not_found" | "error";
  tree: Tree | null;
  savedMessage: string | null;
  error: string | null;
};

export type ClusterSnapshot = {
  id: string | number;
  offset: number;
  status: "loading" | "ready" | "error";
  total: number | null;
  items: readonly Summary[];
  error: string | null;
};

export type MapSnapshot = {
  viewport: Bounds | null;
  zoom: number | null;
  markers: readonly MapItem[];
  basemapError: boolean;
  canopyError: boolean;
};

export type OfflineSnapshot = {
  packStatus: OfflinePackStatus | null;
  progress: OfflineProgress | null;
  error: string | null;
  planBytes: number | null;
};

export type AtlasSnapshot = {
  version: "1.0.0";
  phase: AtlasPhase;
  view: ViewState | null;
  datasets: readonly DatasetSnapshot[];
  mode: AtlasMode;
  shell: { ready: boolean; status: string };
  offline: OfflineSnapshot;
  search: SearchSnapshot;
  location: { message: string };
  session: { ready: boolean; error: string | null };
  results: ResultsSnapshot;
  detail: DetailSnapshot;
  cluster: ClusterSnapshot | null;
  map: MapSnapshot;
  availableActions: readonly AtlasActionType[];
};

export type AtlasErrorCode =
  | "invalid_action"
  | "action_unavailable"
  | "action_disabled"
  | "not_found"
  | "execution_failed";

export type AtlasActionResult =
  | { ok: true; action: AtlasAction; state: AtlasSnapshot }
  | {
      ok: false;
      action: unknown;
      code: AtlasErrorCode;
      message: string;
      state: AtlasSnapshot;
    };

export type DispatchMeta = {
  source?: "human" | "machine" | undefined;
  activation?: Activation | undefined;
  trigger?: HTMLElement | undefined;
};

export type AtlasHandlerOutcome =
  | { ok: true }
  | { ok: false; code: Exclude<AtlasErrorCode, "invalid_action">; message: string }
  | void;

export type AtlasActionHandler<T extends AtlasActionType> = (
  action: AtlasActionByType<T>,
  meta: DispatchMeta,
) => AtlasHandlerOutcome | Promise<AtlasHandlerOutcome>;

export type AtlasActionHandlers = {
  [K in AtlasActionType]?: AtlasActionHandler<K> | undefined;
};

export type AtlasEvent =
  | {
      kind: "action";
      source: "human" | "machine";
      result: AtlasActionResult;
    }
  | {
      kind: "state";
      state: AtlasSnapshot;
    };

export type AtlasConvenienceActions = {
  reload: () => Promise<AtlasActionResult>;
  resetHome: () => Promise<AtlasActionResult>;
  retryCatalogue: () => Promise<AtlasActionResult>;
  openFrozenRelease: () => Promise<AtlasActionResult>;
  selectCity: (city: DatasetId) => Promise<AtlasActionResult>;
  setMode: (mode: AtlasMode) => Promise<AtlasActionResult>;
  downloadCity: () => Promise<AtlasActionResult>;
  cancelDownload: () => Promise<AtlasActionResult>;
  setSearchDraft: (text: string) => Promise<AtlasActionResult>;
  openSuggestions: () => Promise<AtlasActionResult>;
  closeSuggestions: () => Promise<AtlasActionResult>;
  moveSearchHighlight: (direction: "next" | "previous") => Promise<AtlasActionResult>;
  highlightSearchChoice: (key: string | null) => Promise<AtlasActionResult>;
  chooseSearchOption: (choice: SearchChoiceInput) => Promise<AtlasActionResult>;
  submitSearch: (query?: string) => Promise<AtlasActionResult>;
  locateNearMe: (position?: Position) => Promise<AtlasActionResult>;
  setCanopy: (enabled: boolean) => Promise<AtlasActionResult>;
  retrySession: () => Promise<AtlasActionResult>;
  retryResults: () => Promise<AtlasActionResult>;
  setResultsPage: (offset: number) => Promise<AtlasActionResult>;
  nextResultsPage: () => Promise<AtlasActionResult>;
  previousResultsPage: () => Promise<AtlasActionResult>;
  clearFilters: () => Promise<AtlasActionResult>;
  selectTree: (treeKey: string) => Promise<AtlasActionResult>;
  closeDetail: () => Promise<AtlasActionResult>;
  retryDetail: () => Promise<AtlasActionResult>;
  saveDetailOffline: () => Promise<AtlasActionResult>;
  openCluster: (clusterId: string | number) => Promise<AtlasActionResult>;
  closeCluster: () => Promise<AtlasActionResult>;
  setClusterPage: (offset: number) => Promise<AtlasActionResult>;
  nextClusterPage: () => Promise<AtlasActionResult>;
  previousClusterPage: () => Promise<AtlasActionResult>;
  zoomIn: () => Promise<AtlasActionResult>;
  zoomOut: () => Promise<AtlasActionResult>;
  setMapViewport: (bounds: Bounds, zoom?: number) => Promise<AtlasActionResult>;
  setMapCenterZoom: (center: Position, zoom: number) => Promise<AtlasActionResult>;
  searchThisArea: () => Promise<AtlasActionResult>;
  setArea: (area: Bounds | null) => Promise<AtlasActionResult>;
};

export interface AtlasApi {
  readonly version: "1.0.0";
  getState(): AtlasSnapshot;
  describe(): readonly AtlasActionDescription[];
  dispatch(action: AtlasAction, meta?: DispatchMeta): Promise<AtlasActionResult>;
  dispatch(action: unknown, meta?: DispatchMeta): Promise<AtlasActionResult>;
  subscribe(listener: (event: AtlasEvent) => void): () => void;
  waitFor(predicate: (state: AtlasSnapshot) => boolean, timeoutMs?: number): Promise<AtlasSnapshot>;
  readonly actions: AtlasConvenienceActions;
}

export interface AtlasController extends AtlasApi {
  registerHandlers(handlers: AtlasActionHandlers): () => void;
  updateState(patch: Partial<AtlasSnapshot> | ((prev: AtlasSnapshot) => AtlasSnapshot)): void;
}

export function createInitialSnapshot(): AtlasSnapshot {
  return {
    version: "1.0.0",
    phase: "loading",
    view: null,
    datasets: [],
    mode: "api",
    shell: { ready: false, status: "" },
    offline: { packStatus: null, progress: null, error: null, planBytes: null },
    search: {
      draft: "",
      open: false,
      expanded: false,
      highlight: null,
      activeChoiceIndex: -1,
      choices: [],
    },
    location: { message: "" },
    session: { ready: false, error: null },
    results: {
      status: "idle",
      offset: 0,
      limit: 30,
      total: null,
      locatedTotal: null,
      viewportLocatedTotal: null,
      items: [],
      markersCount: 0,
      mapAggregated: false,
      error: null,
    },
    detail: {
      selectedId: null,
      status: "idle",
      tree: null,
      savedMessage: null,
      error: null,
    },
    cluster: null,
    map: {
      viewport: null,
      zoom: null,
      markers: [],
      basemapError: false,
      canopyError: false,
    },
    availableActions: [],
  };
}

let cachedDescriptions: readonly AtlasActionDescription[] | null = null;

export function describeAtlasActions(): readonly AtlasActionDescription[] {
  if (cachedDescriptions !== null) return cachedDescriptions;
  cachedDescriptions = ATLAS_ACTION_TYPES.map((type) => ({
    type,
    summary: ATLAS_ACTION_SUMMARIES[type],
    inputSchema: z.toJSONSchema(ATLAS_ACTION_SCHEMAS[type]),
  }));
  return cachedDescriptions;
}

type HandlerStacks = {
  [K in AtlasActionType]: AtlasActionHandler<K>[];
};

function createHandlerStacks(): HandlerStacks {
  return {
    "app.reload": [],
    "app.resetHome": [],
    "catalogue.retry": [],
    "release.openFrozen": [],
    "city.select": [],
    "mode.set": [],
    "offline.downloadCity": [],
    "offline.cancelDownload": [],
    "search.setDraft": [],
    "search.openSuggestions": [],
    "search.closeSuggestions": [],
    "search.moveHighlight": [],
    "search.highlightChoice": [],
    "search.choose": [],
    "search.submit": [],
    "location.nearMe": [],
    "canopy.set": [],
    "session.retry": [],
    "results.retry": [],
    "results.setPage": [],
    "results.nextPage": [],
    "results.previousPage": [],
    "filters.clear": [],
    "tree.select": [],
    "detail.close": [],
    "detail.retry": [],
    "detail.saveOffline": [],
    "cluster.open": [],
    "cluster.close": [],
    "cluster.setPage": [],
    "cluster.nextPage": [],
    "cluster.previousPage": [],
    "map.zoomIn": [],
    "map.zoomOut": [],
    "map.setViewport": [],
    "map.setCenterZoom": [],
    "map.searchThisArea": [],
    "map.setArea": [],
  };
}

function activeHandler<T extends AtlasActionType>(
  stacks: HandlerStacks,
  type: T,
): AtlasActionHandler<T> | undefined {
  const stack = stacks[type];
  return stack[stack.length - 1];
}

function pushHandler<T extends AtlasActionType>(
  stacks: HandlerStacks,
  type: T,
  handler: AtlasActionHandler<T>,
): () => void {
  const stack = stacks[type];
  stack.push(handler);
  return () => {
    const idx = stack.lastIndexOf(handler);
    if (idx >= 0) stack.splice(idx, 1);
  };
}

function invokeStackHandler(
  stacks: HandlerStacks,
  action: AtlasAction,
  meta: DispatchMeta,
): AtlasHandlerOutcome | Promise<AtlasHandlerOutcome> | undefined {
  switch (action.type) {
    case "app.reload":
      return activeHandler(stacks, "app.reload")?.(action, meta);
    case "app.resetHome":
      return activeHandler(stacks, "app.resetHome")?.(action, meta);
    case "catalogue.retry":
      return activeHandler(stacks, "catalogue.retry")?.(action, meta);
    case "release.openFrozen":
      return activeHandler(stacks, "release.openFrozen")?.(action, meta);
    case "city.select":
      return activeHandler(stacks, "city.select")?.(action, meta);
    case "mode.set":
      return activeHandler(stacks, "mode.set")?.(action, meta);
    case "offline.downloadCity":
      return activeHandler(stacks, "offline.downloadCity")?.(action, meta);
    case "offline.cancelDownload":
      return activeHandler(stacks, "offline.cancelDownload")?.(action, meta);
    case "search.setDraft":
      return activeHandler(stacks, "search.setDraft")?.(action, meta);
    case "search.openSuggestions":
      return activeHandler(stacks, "search.openSuggestions")?.(action, meta);
    case "search.closeSuggestions":
      return activeHandler(stacks, "search.closeSuggestions")?.(action, meta);
    case "search.moveHighlight":
      return activeHandler(stacks, "search.moveHighlight")?.(action, meta);
    case "search.highlightChoice":
      return activeHandler(stacks, "search.highlightChoice")?.(action, meta);
    case "search.choose":
      return activeHandler(stacks, "search.choose")?.(action, meta);
    case "search.submit":
      return activeHandler(stacks, "search.submit")?.(action, meta);
    case "location.nearMe":
      return activeHandler(stacks, "location.nearMe")?.(action, meta);
    case "canopy.set":
      return activeHandler(stacks, "canopy.set")?.(action, meta);
    case "session.retry":
      return activeHandler(stacks, "session.retry")?.(action, meta);
    case "results.retry":
      return activeHandler(stacks, "results.retry")?.(action, meta);
    case "results.setPage":
      return activeHandler(stacks, "results.setPage")?.(action, meta);
    case "results.nextPage":
      return activeHandler(stacks, "results.nextPage")?.(action, meta);
    case "results.previousPage":
      return activeHandler(stacks, "results.previousPage")?.(action, meta);
    case "filters.clear":
      return activeHandler(stacks, "filters.clear")?.(action, meta);
    case "tree.select":
      return activeHandler(stacks, "tree.select")?.(action, meta);
    case "detail.close":
      return activeHandler(stacks, "detail.close")?.(action, meta);
    case "detail.retry":
      return activeHandler(stacks, "detail.retry")?.(action, meta);
    case "detail.saveOffline":
      return activeHandler(stacks, "detail.saveOffline")?.(action, meta);
    case "cluster.open":
      return activeHandler(stacks, "cluster.open")?.(action, meta);
    case "cluster.close":
      return activeHandler(stacks, "cluster.close")?.(action, meta);
    case "cluster.setPage":
      return activeHandler(stacks, "cluster.setPage")?.(action, meta);
    case "cluster.nextPage":
      return activeHandler(stacks, "cluster.nextPage")?.(action, meta);
    case "cluster.previousPage":
      return activeHandler(stacks, "cluster.previousPage")?.(action, meta);
    case "map.zoomIn":
      return activeHandler(stacks, "map.zoomIn")?.(action, meta);
    case "map.zoomOut":
      return activeHandler(stacks, "map.zoomOut")?.(action, meta);
    case "map.setViewport":
      return activeHandler(stacks, "map.setViewport")?.(action, meta);
    case "map.setCenterZoom":
      return activeHandler(stacks, "map.setCenterZoom")?.(action, meta);
    case "map.searchThisArea":
      return activeHandler(stacks, "map.searchThisArea")?.(action, meta);
    case "map.setArea":
      return activeHandler(stacks, "map.setArea")?.(action, meta);
  }
}

export function createAtlasController(): AtlasController {
  let state: AtlasSnapshot = createInitialSnapshot();
  const stacks = createHandlerStacks();
  const listeners = new Set<(event: AtlasEvent) => void>();

  function emit(event: AtlasEvent): void {
    for (const listener of [...listeners]) {
      listener(event);
    }
  }

  function currentAvailableActions(): readonly AtlasActionType[] {
    return ATLAS_ACTION_TYPES.filter((type) => stacks[type].length > 0);
  }

  function refreshAvailableActions(): void {
    const next = currentAvailableActions();
    const prev = state.availableActions;
    if (next.length === prev.length && next.every((item, index) => item === prev[index])) return;
    state = { ...state, availableActions: next };
  }

  function registerHandlers(handlers: AtlasActionHandlers): () => void {
    const cleanups: Array<() => void> = [];
    for (const type of ATLAS_ACTION_TYPES) {
      const fn = handlers[type];
      if (fn === undefined) continue;
      switch (type) {
        case "app.reload":
          if (handlers["app.reload"])
            cleanups.push(pushHandler(stacks, "app.reload", handlers["app.reload"]));
          break;
        case "app.resetHome":
          if (handlers["app.resetHome"])
            cleanups.push(pushHandler(stacks, "app.resetHome", handlers["app.resetHome"]));
          break;
        case "catalogue.retry":
          if (handlers["catalogue.retry"])
            cleanups.push(pushHandler(stacks, "catalogue.retry", handlers["catalogue.retry"]));
          break;
        case "release.openFrozen":
          if (handlers["release.openFrozen"])
            cleanups.push(
              pushHandler(stacks, "release.openFrozen", handlers["release.openFrozen"]),
            );
          break;
        case "city.select":
          if (handlers["city.select"])
            cleanups.push(pushHandler(stacks, "city.select", handlers["city.select"]));
          break;
        case "mode.set":
          if (handlers["mode.set"])
            cleanups.push(pushHandler(stacks, "mode.set", handlers["mode.set"]));
          break;
        case "offline.downloadCity":
          if (handlers["offline.downloadCity"])
            cleanups.push(
              pushHandler(stacks, "offline.downloadCity", handlers["offline.downloadCity"]),
            );
          break;
        case "offline.cancelDownload":
          if (handlers["offline.cancelDownload"])
            cleanups.push(
              pushHandler(stacks, "offline.cancelDownload", handlers["offline.cancelDownload"]),
            );
          break;
        case "search.setDraft":
          if (handlers["search.setDraft"])
            cleanups.push(pushHandler(stacks, "search.setDraft", handlers["search.setDraft"]));
          break;
        case "search.openSuggestions":
          if (handlers["search.openSuggestions"])
            cleanups.push(
              pushHandler(stacks, "search.openSuggestions", handlers["search.openSuggestions"]),
            );
          break;
        case "search.closeSuggestions":
          if (handlers["search.closeSuggestions"])
            cleanups.push(
              pushHandler(stacks, "search.closeSuggestions", handlers["search.closeSuggestions"]),
            );
          break;
        case "search.moveHighlight":
          if (handlers["search.moveHighlight"])
            cleanups.push(
              pushHandler(stacks, "search.moveHighlight", handlers["search.moveHighlight"]),
            );
          break;
        case "search.highlightChoice":
          if (handlers["search.highlightChoice"])
            cleanups.push(
              pushHandler(stacks, "search.highlightChoice", handlers["search.highlightChoice"]),
            );
          break;
        case "search.choose":
          if (handlers["search.choose"])
            cleanups.push(pushHandler(stacks, "search.choose", handlers["search.choose"]));
          break;
        case "search.submit":
          if (handlers["search.submit"])
            cleanups.push(pushHandler(stacks, "search.submit", handlers["search.submit"]));
          break;
        case "location.nearMe":
          if (handlers["location.nearMe"])
            cleanups.push(pushHandler(stacks, "location.nearMe", handlers["location.nearMe"]));
          break;
        case "canopy.set":
          if (handlers["canopy.set"])
            cleanups.push(pushHandler(stacks, "canopy.set", handlers["canopy.set"]));
          break;
        case "session.retry":
          if (handlers["session.retry"])
            cleanups.push(pushHandler(stacks, "session.retry", handlers["session.retry"]));
          break;
        case "results.retry":
          if (handlers["results.retry"])
            cleanups.push(pushHandler(stacks, "results.retry", handlers["results.retry"]));
          break;
        case "results.setPage":
          if (handlers["results.setPage"])
            cleanups.push(pushHandler(stacks, "results.setPage", handlers["results.setPage"]));
          break;
        case "results.nextPage":
          if (handlers["results.nextPage"])
            cleanups.push(pushHandler(stacks, "results.nextPage", handlers["results.nextPage"]));
          break;
        case "results.previousPage":
          if (handlers["results.previousPage"])
            cleanups.push(
              pushHandler(stacks, "results.previousPage", handlers["results.previousPage"]),
            );
          break;
        case "filters.clear":
          if (handlers["filters.clear"])
            cleanups.push(pushHandler(stacks, "filters.clear", handlers["filters.clear"]));
          break;
        case "tree.select":
          if (handlers["tree.select"])
            cleanups.push(pushHandler(stacks, "tree.select", handlers["tree.select"]));
          break;
        case "detail.close":
          if (handlers["detail.close"])
            cleanups.push(pushHandler(stacks, "detail.close", handlers["detail.close"]));
          break;
        case "detail.retry":
          if (handlers["detail.retry"])
            cleanups.push(pushHandler(stacks, "detail.retry", handlers["detail.retry"]));
          break;
        case "detail.saveOffline":
          if (handlers["detail.saveOffline"])
            cleanups.push(
              pushHandler(stacks, "detail.saveOffline", handlers["detail.saveOffline"]),
            );
          break;
        case "cluster.open":
          if (handlers["cluster.open"])
            cleanups.push(pushHandler(stacks, "cluster.open", handlers["cluster.open"]));
          break;
        case "cluster.close":
          if (handlers["cluster.close"])
            cleanups.push(pushHandler(stacks, "cluster.close", handlers["cluster.close"]));
          break;
        case "cluster.setPage":
          if (handlers["cluster.setPage"])
            cleanups.push(pushHandler(stacks, "cluster.setPage", handlers["cluster.setPage"]));
          break;
        case "cluster.nextPage":
          if (handlers["cluster.nextPage"])
            cleanups.push(pushHandler(stacks, "cluster.nextPage", handlers["cluster.nextPage"]));
          break;
        case "cluster.previousPage":
          if (handlers["cluster.previousPage"])
            cleanups.push(
              pushHandler(stacks, "cluster.previousPage", handlers["cluster.previousPage"]),
            );
          break;
        case "map.zoomIn":
          if (handlers["map.zoomIn"])
            cleanups.push(pushHandler(stacks, "map.zoomIn", handlers["map.zoomIn"]));
          break;
        case "map.zoomOut":
          if (handlers["map.zoomOut"])
            cleanups.push(pushHandler(stacks, "map.zoomOut", handlers["map.zoomOut"]));
          break;
        case "map.setViewport":
          if (handlers["map.setViewport"])
            cleanups.push(pushHandler(stacks, "map.setViewport", handlers["map.setViewport"]));
          break;
        case "map.setCenterZoom":
          if (handlers["map.setCenterZoom"])
            cleanups.push(pushHandler(stacks, "map.setCenterZoom", handlers["map.setCenterZoom"]));
          break;
        case "map.searchThisArea":
          if (handlers["map.searchThisArea"])
            cleanups.push(
              pushHandler(stacks, "map.searchThisArea", handlers["map.searchThisArea"]),
            );
          break;
        case "map.setArea":
          if (handlers["map.setArea"])
            cleanups.push(pushHandler(stacks, "map.setArea", handlers["map.setArea"]));
          break;
      }
    }
    refreshAvailableActions();
    return () => {
      for (const cleanup of cleanups) cleanup();
      refreshAvailableActions();
    };
  }

  function updateState(
    patch: Partial<AtlasSnapshot> | ((prev: AtlasSnapshot) => AtlasSnapshot),
  ): void {
    const next = typeof patch === "function" ? patch(state) : { ...state, ...patch };
    state = {
      ...next,
      availableActions: currentAvailableActions(),
    };
    emit({ kind: "state", state });
  }

  function dispatch(rawAction: unknown, meta: DispatchMeta = {}): Promise<AtlasActionResult> {
    const source = meta.source ?? "machine";
    const parsed = atlasActionSchema.safeParse(rawAction);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const result: AtlasActionResult = {
        ok: false,
        action: rawAction,
        code: "invalid_action",
        message: issue
          ? `${issue.path.join(".") || "action"}: ${issue.message}`
          : "Invalid action payload.",
        state,
      };
      emit({ kind: "action", source, result });
      return Promise.resolve(result);
    }
    const action = parsed.data;
    if (stacks[action.type].length === 0) {
      const result: AtlasActionResult = {
        ok: false,
        action,
        code: "action_unavailable",
        message: `Action "${action.type}" is not available in the current view state.`,
        state,
      };
      emit({ kind: "action", source, result });
      return Promise.resolve(result);
    }

    let rawOutcome: AtlasHandlerOutcome | Promise<AtlasHandlerOutcome> | undefined;
    try {
      rawOutcome = invokeStackHandler(stacks, action, { ...meta, source });
    } catch (error: unknown) {
      const result: AtlasActionResult = {
        ok: false,
        action,
        code: "execution_failed",
        message: error instanceof Error ? error.message : "Action execution failed.",
        state,
      };
      emit({ kind: "action", source, result });
      return Promise.resolve(result);
    }

    const finalize = (outcome: AtlasHandlerOutcome): AtlasActionResult => {
      const result: AtlasActionResult =
        outcome !== undefined && !outcome.ok
          ? {
              ok: false,
              action,
              code: outcome.code,
              message: outcome.message,
              state,
            }
          : {
              ok: true,
              action,
              state,
            };
      emit({ kind: "action", source, result });
      return result;
    };

    const settle = (outcome: AtlasHandlerOutcome): Promise<AtlasActionResult> => {
      const failed = outcome !== undefined && !outcome.ok;
      if (failed) {
        return Promise.resolve(finalize(outcome));
      }
      // Yield a macrotask tick so React commits queued state/route transitions
      // and refreshes snapshot/handlers before sequential awaited machine calls run.
      return new Promise<AtlasActionResult>((resolve) => {
        setTimeout(() => {
          resolve(finalize(outcome));
        }, 0);
      });
    };

    if (rawOutcome instanceof Promise) {
      return rawOutcome.then(settle, (error: unknown) => {
        const result: AtlasActionResult = {
          ok: false,
          action,
          code: "execution_failed",
          message: error instanceof Error ? error.message : "Action execution failed.",
          state,
        };
        emit({ kind: "action", source, result });
        return result;
      });
    }
    return settle(rawOutcome);
  }

  function subscribe(listener: (event: AtlasEvent) => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function waitFor(
    predicate: (snapshot: AtlasSnapshot) => boolean,
    timeoutMs = 15_000,
  ): Promise<AtlasSnapshot> {
    if (predicate(state)) return Promise.resolve(state);
    return new Promise<AtlasSnapshot>((resolve, reject) => {
      const timer = setTimeout(() => {
        unsubscribe();
        reject(new Error(`Timed out after ${timeoutMs}ms waiting for Tree Atlas state.`));
      }, timeoutMs);
      const unsubscribe = subscribe((event) => {
        const current = event.kind === "state" ? event.state : event.result.state;
        if (predicate(current)) {
          clearTimeout(timer);
          unsubscribe();
          resolve(current);
        }
      });
    });
  }

  const actions: AtlasConvenienceActions = {
    reload: () => dispatch({ type: "app.reload" }),
    resetHome: () => dispatch({ type: "app.resetHome" }),
    retryCatalogue: () => dispatch({ type: "catalogue.retry" }),
    openFrozenRelease: () => dispatch({ type: "release.openFrozen" }),
    selectCity: (city) => dispatch({ type: "city.select", city }),
    setMode: (mode) => dispatch({ type: "mode.set", mode }),
    downloadCity: () => dispatch({ type: "offline.downloadCity" }),
    cancelDownload: () => dispatch({ type: "offline.cancelDownload" }),
    setSearchDraft: (text) => dispatch({ type: "search.setDraft", text }),
    openSuggestions: () => dispatch({ type: "search.openSuggestions" }),
    closeSuggestions: () => dispatch({ type: "search.closeSuggestions" }),
    moveSearchHighlight: (direction) => dispatch({ type: "search.moveHighlight", direction }),
    highlightSearchChoice: (key) => dispatch({ type: "search.highlightChoice", key }),
    chooseSearchOption: (choice) => dispatch({ type: "search.choose", choice }),
    submitSearch: (query) =>
      dispatch(query === undefined ? { type: "search.submit" } : { type: "search.submit", query }),
    locateNearMe: (position) =>
      dispatch(
        position === undefined
          ? { type: "location.nearMe" }
          : { type: "location.nearMe", position },
      ),
    setCanopy: (enabled) => dispatch({ type: "canopy.set", enabled }),
    retrySession: () => dispatch({ type: "session.retry" }),
    retryResults: () => dispatch({ type: "results.retry" }),
    setResultsPage: (offset) => dispatch({ type: "results.setPage", offset }),
    nextResultsPage: () => dispatch({ type: "results.nextPage" }),
    previousResultsPage: () => dispatch({ type: "results.previousPage" }),
    clearFilters: () => dispatch({ type: "filters.clear" }),
    selectTree: (treeKey) => dispatch({ type: "tree.select", treeKey }),
    closeDetail: () => dispatch({ type: "detail.close" }),
    retryDetail: () => dispatch({ type: "detail.retry" }),
    saveDetailOffline: () => dispatch({ type: "detail.saveOffline" }),
    openCluster: (clusterId) => dispatch({ type: "cluster.open", clusterId }),
    closeCluster: () => dispatch({ type: "cluster.close" }),
    setClusterPage: (offset) => dispatch({ type: "cluster.setPage", offset }),
    nextClusterPage: () => dispatch({ type: "cluster.nextPage" }),
    previousClusterPage: () => dispatch({ type: "cluster.previousPage" }),
    zoomIn: () => dispatch({ type: "map.zoomIn" }),
    zoomOut: () => dispatch({ type: "map.zoomOut" }),
    setMapViewport: (bounds, zoom) =>
      dispatch(
        zoom === undefined
          ? { type: "map.setViewport", bounds }
          : { type: "map.setViewport", bounds, zoom },
      ),
    setMapCenterZoom: (center, zoom) => dispatch({ type: "map.setCenterZoom", center, zoom }),
    searchThisArea: () => dispatch({ type: "map.searchThisArea" }),
    setArea: (area) => dispatch({ type: "map.setArea", area }),
  };

  return {
    version: "1.0.0",
    getState: () => state,
    describe: describeAtlasActions,
    dispatch,
    subscribe,
    waitFor,
    actions,
    registerHandlers,
    updateState,
  };
}

export const AtlasControllerContext = createContext<AtlasController | null>(null);

export function useAtlasController(): AtlasController {
  const controller = useContext(AtlasControllerContext);
  if (controller === null) {
    throw new Error("AtlasControllerContext is missing.");
  }
  return controller;
}

declare global {
  interface Window {
    treeAtlas?: AtlasApi;
  }
}
