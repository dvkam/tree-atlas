import { createContext, useContext } from "react";
import { z, nonemptyString, nonnegativeInt, withDefault } from "./validation.ts";
import { boundsSchema, datasetIdSchema, positionSchema } from "./domain.ts";
import type { Bounds, DatasetId, Position, Tree } from "./domain.ts";
import { maxMapZoom } from "./index-format.ts";
import type { MapGroup, MapItem, Summary } from "./index-format.ts";
import type { InvalidLink, ViewState } from "./navigation.ts";
import type { SuggestionField } from "./suggest.ts";
import type { Activation } from "./trigger-motion.ts";

/** Google may return a nearby panorama or none at all. Never send a tree ID. */
export function nearbyImagery(position: Position) {
  const [lon, lat] = position;
  return (
    "https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=" +
    encodeURIComponent(lat + "," + lon)
  );
}

export const projectUrl = "https://github.com/dvkam/tree-atlas";
export const basemapUrl = "https://www.openstreetmap.org/copyright";
export const canopyUrl =
  "https://land.copernicus.eu/en/products/urban-atlas/street-tree-layer-stl-2021";

export type AtlasPhase =
  | "loading"
  | "error"
  | "unavailable_city"
  | "unavailable_release"
  | "ready"
  | "fatal";

const searchText = z.string().check(z.maxLength(500));
const mapZoom = z.number().check(z.gte(0), z.lte(maxMapZoom));
const zoomLevels = z.optional(z.int().check(z.gte(1), z.lte(maxMapZoom)));
export const suggestionFieldSchema = z.enum(["species", "location", "tag"]);

export const mapGroupSchema = z.object({
  id: nonnegativeInt,
  part: withDefault(z.nullable(nonnegativeInt), null),
});

export const searchChoiceInputSchema = z.union([
  z.object({ kind: z.literal("city"), city: datasetIdSchema }),
  z.object({
    kind: z.literal("term"),
    text: searchText,
    field: z.optional(suggestionFieldSchema),
  }),
  z.object({ kind: z.literal("submit"), text: searchText }),
  z.object({ index: nonnegativeInt }),
]);
export type SearchChoiceInput = z.infer<typeof searchChoiceInputSchema>;

export const ATLAS_ACTION_SCHEMAS = {
  "app.reload": z.object({ type: z.literal("app.reload") }),
  "app.resetHome": z.object({ type: z.literal("app.resetHome") }),
  "catalogue.retry": z.object({ type: z.literal("catalogue.retry") }),
  "release.openCurrent": z.object({ type: z.literal("release.openCurrent") }),
  "release.openOwner": z.object({ type: z.literal("release.openOwner") }),
  "city.browseCountry": z.object({
    type: z.literal("city.browseCountry"),
    country: nonemptyString,
  }),
  "city.select": z.object({ type: z.literal("city.select"), city: datasetIdSchema }),
  "search.setDraft": z.object({
    type: z.literal("search.setDraft"),
    text: searchText,
  }),
  "search.openSuggestions": z.object({ type: z.literal("search.openSuggestions") }),
  "search.closeSuggestions": z.object({ type: z.literal("search.closeSuggestions") }),
  "search.moveHighlight": z.object({
    type: z.literal("search.moveHighlight"),
    direction: z.enum(["next", "previous"]),
  }),
  "search.highlightChoice": z.object({
    type: z.literal("search.highlightChoice"),
    key: z.nullable(z.string()),
  }),
  "search.choose": z.object({
    type: z.literal("search.choose"),
    choice: searchChoiceInputSchema,
  }),
  "search.submit": z.object({
    type: z.literal("search.submit"),
    query: z.optional(searchText),
  }),
  "location.nearMe": z.object({
    type: z.literal("location.nearMe"),
    position: z.optional(positionSchema),
  }),
  "canopy.set": z.object({ type: z.literal("canopy.set"), enabled: z.boolean() }),
  "session.retry": z.object({ type: z.literal("session.retry") }),
  "results.retry": z.object({ type: z.literal("results.retry") }),
  "results.setPage": z.object({
    type: z.literal("results.setPage"),
    offset: nonnegativeInt,
  }),
  "results.nextPage": z.object({ type: z.literal("results.nextPage") }),
  "results.previousPage": z.object({ type: z.literal("results.previousPage") }),
  "filters.clear": z.object({ type: z.literal("filters.clear") }),
  "filters.clearSearch": z.object({ type: z.literal("filters.clearSearch") }),
  "filters.clearArea": z.object({ type: z.literal("filters.clearArea") }),
  "tree.select": z.object({
    type: z.literal("tree.select"),
    treeKey: z.string().check(z.minLength(1), z.maxLength(200)),
  }),
  "tree.openForeignOwner": z.object({ type: z.literal("tree.openForeignOwner") }),
  "detail.close": z.object({ type: z.literal("detail.close") }),
  "detail.retry": z.object({ type: z.literal("detail.retry") }),
  "group.open": z.object({
    type: z.literal("group.open"),
    group: mapGroupSchema,
  }),
  "group.close": z.object({ type: z.literal("group.close") }),
  "sourceNotes.set": z.object({ type: z.literal("sourceNotes.set"), open: z.boolean() }),
  "link.open": z.object({
    type: z.literal("link.open"),
    target: z.enum(["project", "source", "license", "leaflet", "basemap", "canopy", "imagery"]),
  }),
  "map.hoverTree": z.object({
    type: z.literal("map.hoverTree"),
    treeKey: z.nullable(nonemptyString),
  }),
  "map.panBy": z.object({ type: z.literal("map.panBy"), x: z.number(), y: z.number() }),
  "map.zoomAround": z.object({
    type: z.literal("map.zoomAround"),
    x: z.number(),
    y: z.number(),
    zoom: z.int().check(z.gte(0), z.lte(maxMapZoom)),
  }),
  "map.zoomIn": z.object({
    type: z.literal("map.zoomIn"),
    levels: zoomLevels,
  }),
  "map.zoomOut": z.object({
    type: z.literal("map.zoomOut"),
    levels: zoomLevels,
  }),
  "map.setViewport": z.object({
    type: z.literal("map.setViewport"),
    bounds: boundsSchema,
    zoom: z.optional(mapZoom),
  }),
  "map.setCenterZoom": z.object({
    type: z.literal("map.setCenterZoom"),
    center: positionSchema,
    zoom: mapZoom,
  }),
  "map.zoomCluster": z.object({
    type: z.literal("map.zoomCluster"),
    position: positionSchema,
    zoom: mapZoom,
  }),
  "map.searchThisArea": z.object({ type: z.literal("map.searchThisArea") }),
  "map.setArea": z.object({ type: z.literal("map.setArea"), area: z.nullable(boundsSchema) }),
  "map.showAllRecords": z.object({ type: z.literal("map.showAllRecords") }),
  "map.retryLoad": z.object({ type: z.literal("map.retryLoad") }),
  "map.retryEarlyMap": z.object({ type: z.literal("map.retryEarlyMap") }),
} as const;

// Keep schema, public action order and dispatch keys in one registry.
const [firstAction, ...otherActions] = Object.values(ATLAS_ACTION_SCHEMAS);
if (firstAction === undefined) throw new Error("Missing Tree Atlas action schemas.");
export const atlasActionSchema = z.discriminatedUnion("type", [firstAction, ...otherActions]);

export type AtlasAction = z.infer<typeof atlasActionSchema>;
export type AtlasActionType = AtlasAction["type"];
type ActionsByType = { [Action in AtlasAction as Action["type"]]: Action };
export type AtlasActionOf<T extends AtlasActionType> = ActionsByType[T];
export const ATLAS_ACTION_TYPES: readonly AtlasActionType[] = z.keyof(
  z.object(ATLAS_ACTION_SCHEMAS),
).options;

export type AtlasActionSource = "human" | "machine";

export type AtlasDispatchMeta = {
  source?: AtlasActionSource | undefined;
  activation?: Activation | undefined;
};

export type AtlasSearchChoiceSnapshot =
  | { key: string; kind: "city"; city: DatasetId; label: string; meta: string }
  | { key: string; kind: "term"; text: string; field: SuggestionField; label: string }
  | { key: string; kind: "submit"; text: string; label: string };

export type AtlasSnapshot = {
  phase: AtlasPhase;
  fatalError: string | null;
  availableCities: DatasetId[];
  countryBrowser: { country: string | null; countries: string[]; choices: DatasetId[] } | null;
  view: ViewState;
  invalidLink: InvalidLink;
  archivedRelease: boolean;
  activeCity: DatasetId | null;
  activeRelease: string | null;
  sourceNotesOpen: boolean;
  links: Partial<Record<AtlasActionOf<"link.open">["target"], string>>;
  session: {
    ready: boolean;
    loading: boolean;
    error: string | null;
    spatialError: string | null;
  };
  search: {
    draft: string;
    open: boolean;
    highlightedKey: string | null;
    cityMatches: number;
    choices: AtlasSearchChoiceSnapshot[];
  };
  results: {
    total: number;
    offset: number;
    limit: number;
    loading: boolean;
    error: string | null;
    items: Summary[];
  };
  detail: {
    selectedKey: string | null;
    loading: boolean;
    error: string | null;
    tree: Tree | null;
  };
  group: {
    active: MapGroup | null;
    total: number;
  };
  map: {
    ready: boolean;
    /** Matches the map panel's aria-busy state in the same snapshot as its viewport. */
    updating: boolean;
    loadError: boolean;
    earlyMapError: boolean;
    preview: boolean;
    aggregated: boolean;
    viewport: Bounds | null;
    zoom: number;
    area: Bounds | null;
    canSearchArea: boolean;
    hasViewBounds: boolean;
    hoveredTreeKey: string | null;
    size: [number, number] | null;
    markerCount: number;
    markers: MapItem[];
  };
  location: {
    busy: boolean;
    message: string | null;
  };
  availableActions: AtlasActionType[];
};

export type AtlasErrorCode = "invalid_action" | "unavailable" | "not_found" | "execution_failed";

export type AtlasActionResult =
  | {
      ok: true;
      action: AtlasAction;
      state: AtlasSnapshot;
    }
  | {
      ok: false;
      action: AtlasAction | null;
      code: AtlasErrorCode;
      message: string;
      state: AtlasSnapshot;
    };

export type AtlasActionDescriptor = {
  type: AtlasActionType;
  description: string;
  inputSchema: Record<string, unknown>;
};

export type AtlasEvent =
  | { kind: "state"; state: AtlasSnapshot }
  | { kind: "action"; source: AtlasActionSource; result: AtlasActionResult };

export type AtlasHandlerOutcome =
  | void
  | { ok: true; waitForRender?: boolean | undefined }
  | { ok: false; code: AtlasErrorCode; message: string };

export type AtlasActionHandler<T extends AtlasActionType> = (
  action: AtlasActionOf<T>,
  meta: { source: AtlasActionSource; activation: Activation | undefined },
) => AtlasHandlerOutcome | Promise<AtlasHandlerOutcome>;

export type AtlasHandlerMap = {
  [K in AtlasActionType]?: AtlasActionHandler<K>;
};

export type AtlasConvenienceActions = {
  reload: () => Promise<AtlasActionResult>;
  resetHome: () => Promise<AtlasActionResult>;
  retryCatalogue: () => Promise<AtlasActionResult>;
  openCurrentRelease: () => Promise<AtlasActionResult>;
  openReleaseOwner: () => Promise<AtlasActionResult>;
  browseCountry: (country: string) => Promise<AtlasActionResult>;
  selectCity: (city: DatasetId) => Promise<AtlasActionResult>;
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
  clearSearch: () => Promise<AtlasActionResult>;
  clearArea: () => Promise<AtlasActionResult>;
  selectTree: (treeKey: string) => Promise<AtlasActionResult>;
  openForeignTreeOwner: () => Promise<AtlasActionResult>;
  closeDetail: () => Promise<AtlasActionResult>;
  retryDetail: () => Promise<AtlasActionResult>;
  openGroup: (group: MapGroup) => Promise<AtlasActionResult>;
  closeGroup: () => Promise<AtlasActionResult>;
  setSourceNotesOpen: (open: boolean) => Promise<AtlasActionResult>;
  openLink: (target: AtlasActionOf<"link.open">["target"]) => Promise<AtlasActionResult>;
  hoverTree: (treeKey: string | null) => Promise<AtlasActionResult>;
  panMapBy: (x: number, y: number) => Promise<AtlasActionResult>;
  zoomMapAround: (x: number, y: number, zoom: number) => Promise<AtlasActionResult>;
  zoomIn: (levels?: number) => Promise<AtlasActionResult>;
  zoomOut: (levels?: number) => Promise<AtlasActionResult>;
  setMapViewport: (bounds: Bounds, zoom?: number) => Promise<AtlasActionResult>;
  setMapCenterZoom: (center: Position, zoom: number) => Promise<AtlasActionResult>;
  zoomCluster: (position: Position, zoom: number) => Promise<AtlasActionResult>;
  searchThisArea: () => Promise<AtlasActionResult>;
  setArea: (area: Bounds | null) => Promise<AtlasActionResult>;
  showAllRecords: () => Promise<AtlasActionResult>;
  retryMapLoad: () => Promise<AtlasActionResult>;
  retryEarlyMap: () => Promise<AtlasActionResult>;
};

export type AtlasApi = {
  readonly version: "1.0.0";
  getState: () => AtlasSnapshot;
  describe: () => AtlasActionDescriptor[];
  dispatch: (action: unknown, meta?: AtlasDispatchMeta) => Promise<AtlasActionResult>;
  subscribe: (listener: (event: AtlasEvent) => void) => () => void;
  waitFor: (
    predicate: (snapshot: AtlasSnapshot) => boolean,
    timeoutMs?: number,
  ) => Promise<AtlasSnapshot>;
  readonly actions: AtlasConvenienceActions;
};

export type AtlasController = AtlasApi & {
  registerHandlers: (handlers: AtlasHandlerMap) => () => void;
  updateState: (updater: (current: AtlasSnapshot) => AtlasSnapshot) => void;
};

const ACTION_DESCRIPTIONS: Record<AtlasActionType, string> = {
  "app.reload": "Reload the Tree Atlas page.",
  "app.resetHome": "Reset Tree Atlas back to the default home view.",
  "catalogue.retry": "Retry loading the Tree Atlas inventory catalogue.",
  "release.openCurrent": "Open the current release for the active city.",
  "release.openOwner": "Open the requested release in its owning city.",
  "city.browseCountry": "Filter the inventory picker by country without opening an inventory.",
  "city.select": "Switch the active city inventory.",
  "search.setDraft": "Update the search box text without submitting.",
  "search.openSuggestions": "Open the search suggestion menu.",
  "search.closeSuggestions": "Close the search suggestion menu.",
  "search.moveHighlight": "Move the active suggestion highlight forward or backward.",
  "search.highlightChoice": "Highlight a specific suggestion option by key, or clear it.",
  "search.choose": "Activate a city, term, or submit suggestion option.",
  "search.submit": "Submit the current search draft or an explicit query string.",
  "location.nearMe": "Center the map near the user's location or a supplied [lon, lat] position.",
  "canopy.set": "Toggle the canopy overlay layer on or off.",
  "session.retry": "Retry loading the active city inventory or its spatial index.",
  "results.retry": "Retry the current search results query.",
  "results.setPage": "Jump to a specific result page offset.",
  "results.nextPage": "Advance to the next page of matching trees.",
  "results.previousPage": "Return to the previous page of matching trees.",
  "filters.clear": "Clear both the active text search and area filter.",
  "filters.clearSearch": "Clear the active text search while preserving the area filter.",
  "filters.clearArea": "Clear the active area filter while preserving the text search.",
  "tree.select": "Select a tree by its dataset:sourceId key and open its details.",
  "tree.openForeignOwner": "Open a cross-city tree key in its owning city.",
  "detail.close": "Close the open tree detail panel and clear the tree selection.",
  "detail.retry": "Retry loading the selected tree's full details.",
  "group.open": "Open the member list for an unsplit map group or cluster.",
  "group.close": "Close the active map group listing and return to all matching results.",
  "sourceNotes.set": "Open or close the inventory source notes.",
  "link.open":
    "Follow a project, source, licence, map credit or nearby imagery link. Imagery opens Google Maps in a new tab.",
  "map.hoverTree": "Show a visible tree dot’s tooltip by dataset:sourceId, or hide it with null.",
  "map.panBy": "Pan the map in CSS pixels. Positive x moves east and positive y moves south.",
  "map.zoomAround": "Zoom around a point in CSS pixels from the top left of the map.",
  "map.zoomIn": "Zoom the map in by the specified number of levels (default 1).",
  "map.zoomOut": "Zoom the map out by the specified number of levels (default 1).",
  "map.setViewport": "Fit the map viewport to geographic bounds [west, south, east, north].",
  "map.setCenterZoom": "Move the map to a geographic center [lon, lat] and zoom level.",
  "map.zoomCluster": "Zoom the map into a cluster marker's geographic position and target zoom.",
  "map.searchThisArea": "Filter results to the currently visible map viewport.",
  "map.setArea": "Apply an explicit geographic area filter or clear it with null.",
  "map.showAllRecords": "Fit the map to the city's full record bounds.",
  "map.retryLoad": "Retry loading the interactive map module after a load error.",
  "map.retryEarlyMap": "Retry loading the early preview map layer.",
};

export function createInitialSnapshot(): AtlasSnapshot {
  return {
    phase: "loading",
    fatalError: null,
    availableCities: [],
    countryBrowser: null,
    view: {
      city: "vienna",
      q: "",
      area: null,
      tree: null,
      release: null,
      canopy: false,
    },
    invalidLink: {},
    archivedRelease: false,
    activeCity: null,
    activeRelease: null,
    sourceNotesOpen: false,
    links: { project: projectUrl },
    session: {
      ready: false,
      loading: true,
      error: null,
      spatialError: null,
    },
    search: {
      draft: "",
      open: false,
      highlightedKey: null,
      cityMatches: 0,
      choices: [],
    },
    results: {
      total: 0,
      offset: 0,
      limit: 25,
      loading: false,
      error: null,
      items: [],
    },
    detail: {
      selectedKey: null,
      loading: false,
      error: null,
      tree: null,
    },
    group: {
      active: null,
      total: 0,
    },
    map: {
      ready: false,
      updating: false,
      loadError: false,
      earlyMapError: false,
      preview: false,
      aggregated: false,
      viewport: null,
      zoom: 12,
      area: null,
      canSearchArea: false,
      hasViewBounds: false,
      hoveredTreeKey: null,
      size: null,
      markerCount: 0,
      markers: [],
    },
    location: {
      busy: false,
      message: null,
    },
    availableActions: [],
  };
}

let cachedDescriptors: AtlasActionDescriptor[] | null = null;

export function describeAtlasActions(): AtlasActionDescriptor[] {
  if (cachedDescriptors !== null) return cachedDescriptors;
  cachedDescriptors = ATLAS_ACTION_TYPES.map((type) => ({
    type,
    description: ACTION_DESCRIPTIONS[type],
    inputSchema: z.toJSONSchema(ATLAS_ACTION_SCHEMAS[type]),
  }));
  return cachedDescriptors;
}

function waitForCommit(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => resolve());
      });
      return;
    }
    setTimeout(resolve, 0);
  });
}

type Registration<K extends AtlasActionType> = { handler: AtlasActionHandler<K> };
type HandlerStacks = {
  [K in AtlasActionType]?: Registration<K>[];
};

function invokeRegisteredHandler<K extends AtlasActionType>(
  stacks: HandlerStacks,
  action: AtlasActionOf<K> & { type: K },
  meta: { source: AtlasActionSource; activation: Activation | undefined },
):
  | { handled: false }
  | { handled: true; outcome: AtlasHandlerOutcome | Promise<AtlasHandlerOutcome> } {
  const handler = stacks[action.type]?.at(-1)?.handler;
  if (handler === undefined) return { handled: false };
  return { handled: true, outcome: handler(action, meta) };
}

export function createAtlasController(initial?: AtlasSnapshot): AtlasController {
  let state: AtlasSnapshot = initial ?? createInitialSnapshot();
  const stacks: HandlerStacks = {};
  const listeners = new Set<(event: AtlasEvent) => void>();

  function availableActions(): AtlasActionType[] {
    return ATLAS_ACTION_TYPES.filter((type) => (stacks[type]?.length ?? 0) > 0);
  }

  function emit(event: AtlasEvent): void {
    for (const listener of listeners) {
      listener(event);
    }
  }

  function syncAvailableActions(): void {
    const nextActions = availableActions();
    const same =
      nextActions.length === state.availableActions.length &&
      nextActions.every((action, index) => state.availableActions[index] === action);
    if (same) return;
    state = { ...state, availableActions: nextActions };
    emit({ kind: "state", state });
  }

  function registerHandlers(handlers: AtlasHandlerMap): () => void {
    const cleanups: (() => void)[] = [];
    function pushHandler<K extends AtlasActionType>(key: K, handler: AtlasHandlerMap[K]) {
      if (handler === undefined) return;
      const stack: Registration<K>[] = (stacks[key] ??= []);
      const entry = { handler };
      stack.push(entry);
      cleanups.push(() => {
        const index = stack.indexOf(entry);
        if (index >= 0) stack.splice(index, 1);
      });
    }
    for (const key of ATLAS_ACTION_TYPES) pushHandler(key, handlers[key]);
    syncAvailableActions();
    return () => {
      for (const cleanup of cleanups) cleanup();
      syncAvailableActions();
    };
  }

  function updateState(updater: (current: AtlasSnapshot) => AtlasSnapshot): void {
    const next = updater(state);
    const links = { ...next.links };
    const selected = next.detail.tree;
    if (
      next.phase === "ready" &&
      selected?.position &&
      next.detail.selectedKey === selected.dataset + ":" + selected.sourceId
    ) {
      links.imagery = nearbyImagery(selected.position);
    } else delete links.imagery;
    if (next.map.ready) {
      links.leaflet = "https://leafletjs.com/";
      links.basemap = basemapUrl;
    } else {
      delete links.leaflet;
      delete links.basemap;
    }
    if (next.map.ready && next.view.canopy) links.canopy = canopyUrl;
    else delete links.canopy;
    state = { ...next, links, availableActions: availableActions() };
    emit({ kind: "state", state });
  }

  async function dispatch(
    rawAction: unknown,
    meta?: AtlasDispatchMeta,
  ): Promise<AtlasActionResult> {
    const source: AtlasActionSource = meta?.source ?? "machine";
    const activation = meta?.activation;
    const parsed = atlasActionSchema.safeParse(rawAction);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const result: AtlasActionResult = {
        ok: false,
        action: null,
        code: "invalid_action",
        message: issue
          ? `${issue.path.join(".") || "action"}: ${issue.message}`
          : "Invalid action.",
        state,
      };
      emit({ kind: "action", source, result });
      return result;
    }

    const action = parsed.data;
    let invoked: ReturnType<typeof invokeRegisteredHandler>;
    try {
      invoked = invokeRegisteredHandler(stacks, action, { source, activation });
    } catch (error) {
      const result: AtlasActionResult = {
        ok: false,
        action,
        code: "execution_failed",
        message: error instanceof Error ? error.message : "Action execution failed.",
        state,
      };
      emit({ kind: "action", source, result });
      return result;
    }

    if (!invoked.handled) {
      const result: AtlasActionResult = {
        ok: false,
        action,
        code: "unavailable",
        message: `Action "${action.type}" is not available in the current state.`,
        state,
      };
      emit({ kind: "action", source, result });
      return result;
    }

    try {
      const outcome = await invoked.outcome;
      if (outcome !== undefined && !outcome.ok) {
        const result: AtlasActionResult = {
          ok: false,
          action,
          code: outcome.code,
          message: outcome.message,
          state,
        };
        emit({ kind: "action", source, result });
        return result;
      }
      if (outcome !== undefined && outcome.ok && outcome.waitForRender === true) {
        await waitForCommit();
      }
      const result: AtlasActionResult = { ok: true, action, state };
      emit({ kind: "action", source, result });
      return result;
    } catch (error) {
      const result: AtlasActionResult = {
        ok: false,
        action,
        code: "execution_failed",
        message: error instanceof Error ? error.message : "Action execution failed.",
        state,
      };
      emit({ kind: "action", source, result });
      return result;
    }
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
    openCurrentRelease: () => dispatch({ type: "release.openCurrent" }),
    openReleaseOwner: () => dispatch({ type: "release.openOwner" }),
    browseCountry: (country) => dispatch({ type: "city.browseCountry", country }),
    selectCity: (city) => dispatch({ type: "city.select", city }),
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
    clearSearch: () => dispatch({ type: "filters.clearSearch" }),
    clearArea: () => dispatch({ type: "filters.clearArea" }),
    selectTree: (treeKey) => dispatch({ type: "tree.select", treeKey }),
    openForeignTreeOwner: () => dispatch({ type: "tree.openForeignOwner" }),
    closeDetail: () => dispatch({ type: "detail.close" }),
    retryDetail: () => dispatch({ type: "detail.retry" }),
    openGroup: (group) => dispatch({ type: "group.open", group }),
    closeGroup: () => dispatch({ type: "group.close" }),
    setSourceNotesOpen: (open) => dispatch({ type: "sourceNotes.set", open }),
    openLink: (target) => dispatch({ type: "link.open", target }),
    hoverTree: (treeKey) => dispatch({ type: "map.hoverTree", treeKey }),
    panMapBy: (x, y) => dispatch({ type: "map.panBy", x, y }),
    zoomMapAround: (x, y, zoom) => dispatch({ type: "map.zoomAround", x, y, zoom }),
    zoomIn: (levels = 1) => dispatch({ type: "map.zoomIn", levels }),
    zoomOut: (levels = 1) => dispatch({ type: "map.zoomOut", levels }),
    setMapViewport: (bounds, zoom) =>
      dispatch(
        zoom === undefined
          ? { type: "map.setViewport", bounds }
          : { type: "map.setViewport", bounds, zoom },
      ),
    setMapCenterZoom: (center, zoom) => dispatch({ type: "map.setCenterZoom", center, zoom }),
    zoomCluster: (position, zoom) => dispatch({ type: "map.zoomCluster", position, zoom }),
    searchThisArea: () => dispatch({ type: "map.searchThisArea" }),
    setArea: (area) => dispatch({ type: "map.setArea", area }),
    showAllRecords: () => dispatch({ type: "map.showAllRecords" }),
    retryMapLoad: () => dispatch({ type: "map.retryLoad" }),
    retryEarlyMap: () => dispatch({ type: "map.retryEarlyMap" }),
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
