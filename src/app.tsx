import { InventorySearch } from "./inventory-search.tsx";
import { ChevronIcon, CloseIcon, LeafIcon, LocateIcon } from "./icons.tsx";
import { activation, pressFromPointer, revealFromTrigger } from "./trigger-motion.ts";
import type { Activation } from "./trigger-motion.ts";
import { progressiveMapKey, useProgressiveMap } from "./use-progressive-map.ts";
import { LocationPicker } from "./location-picker.tsx";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { MapRegion } from "./map-region.tsx";
import { useQuery } from "@tanstack/react-query";
import { loadDataset, loadManifest } from "./catalog.ts";
import { measurementLabel, statusLabel, treeKey } from "./domain.ts";
import { inventoryAt } from "./local-inventory.ts";
import type { Bounds, Dataset, Manifest, Tree } from "./domain.ts";
import { createInventorySession } from "./inventory-client.ts";
import type { InventoryClient } from "./inventory-client.ts";
import type { InventoryQuery, MapGroup, Summary } from "./index-format.ts";
import { releaseDataset, treeDataset, useView, viewParams } from "./navigation.ts";
import { normalizeText } from "./normalize-text.ts";
import { searchHelp } from "./search-profile.ts";
import type { InvalidLink, Navigate, ViewState } from "./navigation.ts";

const dataBase = new URL("data/", document.baseURI).href;
const number = new Intl.NumberFormat("en");
const plural = new Intl.PluralRules("en");
const pageSize = 30;
/** "1 record", "2,676 records". */
function recordCount(count: number): string {
  return `${number.format(count)} ${plural.select(count) === "one" ? "record" : "records"}`;
}
function treeTitle(tree: Summary): string {
  return tree.commonName ?? tree.scientificName ?? "Unidentified tree";
}
/** The scientific name, unless it is already the title. */
function treeLatin(tree: Summary): string | null {
  const title = treeTitle(tree);
  return tree.scientificName !== null && tree.scientificName.toLowerCase() !== title.toLowerCase()
    ? tree.scientificName
    : null;
}
function summaryKey(tree: Summary): string {
  return `${tree.dataset}:${tree.sourceId}`;
}
function datasetKey(dataset: Dataset): string {
  return `${dataset.id}:${dataset.release}:${dataset.sha256}`;
}

type NoticeAction = { label: string; handleAction: () => void };
const noActions: readonly NoticeAction[] = [];
/**
 * One notice style. `info` explains a state, `recovery` offers a way out of a link the atlas
 * could not follow, `error` reports a failure. The first action (or Try again) is the primary one.
 */
function Notice({
  title,
  text,
  tone,
  retry,
  actions = noActions,
  children,
}: {
  title: ReactNode;
  text: string;
  tone: "info" | "recovery" | "error";
  retry?: () => void;
  actions?: readonly NoticeAction[];
  children?: ReactNode;
}) {
  const buttons = [
    ...(retry === undefined ? [] : [{ label: "Try again", handleAction: retry }]),
    ...actions,
  ];
  return (
    <div className="notice" data-tone={tone}>
      <h2 tabIndex={-1}>{title}</h2>
      <p>{text}</p>
      {children}
      {buttons.length > 0 && (
        <div className="notice-actions">
          {buttons.map((action, index) => (
            <button
              key={action.label}
              className={index === 0 ? "primary" : undefined}
              onClick={action.handleAction}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Intro({ count }: { count: number }) {
  return (
    <div className="intro">
      <h1>
        Every city has <em>its own canopy.</em>
      </h1>
      <p className="lede">Public tree records from {count} European inventories.</p>
    </div>
  );
}

export function App() {
  const manifest = useQuery({
    queryKey: ["manifest", dataBase],
    queryFn: ({ signal }) => loadManifest(dataBase, signal),
  });
  return (
    <>
      <header className="masthead">
        <a className="brand" href={window.location.pathname}>
          <span className="brand-mark" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          Tree Atlas
        </a>
        <span className="pilot-badge">PUBLIC TREE INVENTORIES</span>
        <a href="https://github.com/dvkam/tree-atlas" className="about-link">
          About this project ↗
        </a>
      </header>
      {manifest.isPending && (
        <main className="page-notice">
          <Notice title="Opening the atlas" tone="info" text="Loading the list of inventories…" />
        </main>
      )}
      {manifest.isError && (
        <main className="page-notice">
          <Notice
            title="The catalogue could not load"
            tone="error"
            text={manifest.error.message}
            retry={() => {
              void manifest.refetch();
            }}
          />
        </main>
      )}
      {manifest.data !== undefined && <Explorer manifest={manifest.data} />}
    </>
  );
}

/**
 * Back and Forward replace what is on screen. When the focused control went with it, focus the
 * heading of what replaced it: an open record, a notice about the link, or the results. Every
 * notice, including a page-level one about a saved link, lives inside the page's `main`.
 */
function useFocusAfterHistory() {
  useEffect(() => {
    let frame = 0;
    function restore() {
      cancelAnimationFrame(frame);
      const started = performance.now();
      const attempt = () => {
        const active = document.activeElement;
        const lost = active === null || active === document.body || !active.isConnected;
        // The restored view renders over a few frames (and loads, after a city change).
        if (!lost) {
          if (performance.now() - started < 1000) frame = requestAnimationFrame(attempt);
          return;
        }
        const target = document.querySelector<HTMLElement>(
          ".tree-detail h2, main .notice h2, #results-heading",
        );
        if (target !== null) target.focus();
        else if (performance.now() - started < 10_000) frame = requestAnimationFrame(attempt);
      };
      frame = requestAnimationFrame(attempt);
    }
    addEventListener("popstate", restore);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener("popstate", restore);
    };
  }, []);
}

function Explorer({ manifest }: { manifest: Manifest }) {
  useFocusAfterHistory();
  const [view, navigate, invalid, canonical] = useView();
  const current = manifest.datasets.find((item) => item.id === view.city);
  const archived = view.release !== null && view.release !== current?.release;
  const archive = useQuery({
    queryKey: ["dataset-release", view.city, view.release],
    queryFn: ({ signal }) => {
      if (view.release === null) throw new Error("No release was selected.");
      return loadDataset(dataBase, view.city, view.release, signal);
    },
    enabled: archived && invalid.city === undefined,
  });
  const clean = Object.keys(invalid).length === 0;
  useEffect(() => {
    // `city=VIENNA` and similar spellings: rewrite the link to the value on screen.
    if (!canonical && clean) navigate(view, { replace: true });
  });
  if (invalid.city !== undefined)
    return <CityRecovery manifest={manifest} view={view} name={invalid.city} navigate={navigate} />;
  if (current === undefined)
    return (
      <main className="page-notice">
        <Notice
          title="This inventory is unavailable"
          tone="error"
          text="Choose another location from the atlas home page."
        />
      </main>
    );
  if (invalid.release !== undefined)
    return (
      <main className="page-notice">
        <Notice
          title="This saved release link is malformed"
          tone="recovery"
          text={`“${invalid.release}” is not a release identifier. We have not substituted newer records.`}
          actions={[
            {
              label: "Open the current release",
              handleAction: () => navigate({ ...view, release: current.release, tree: null }),
            },
          ]}
        />
      </main>
    );
  if (archived && archive.isPending)
    return (
      <main className="page-notice">
        <Notice
          title="Opening the saved release"
          tone="info"
          text="Loading the records as they were when this link was made…"
        />
      </main>
    );
  // A saved release named under another inventory, e.g. a record link with a misspelt city.
  const releaseOwner =
    view.release === null
      ? undefined
      : manifest.datasets.find((item) => item.id === releaseDataset(view.release ?? ""));
  if (archived && archive.isError)
    return (
      <main className="page-notice">
        <Notice
          title="This saved release is unavailable"
          tone="recovery"
          text={`${archive.error.message} We have not substituted newer records.`}
          actions={[
            ...(releaseOwner === undefined || releaseOwner.id === current.id
              ? []
              : [
                  {
                    label: `Open it in ${releaseOwner.city}`,
                    handleAction: () =>
                      navigate({
                        ...view,
                        city: releaseOwner.id,
                        area: null,
                        tree:
                          view.tree !== null && treeDataset(view.tree) === releaseOwner.id
                            ? view.tree
                            : null,
                      }),
                  },
                ]),
            {
              label: "Open the current release",
              handleAction: () => navigate({ ...view, release: current.release, tree: null }),
            },
          ]}
        />
      </main>
    );
  const dataset = archived && archive.data !== undefined ? archive.data : current;
  return (
    <CityExplorer
      manifest={manifest}
      dataset={dataset}
      current={current}
      view={view}
      invalid={invalid}
      navigate={navigate}
    />
  );
}

/** A link named an inventory the atlas does not have. Keep its search and offer the picker. */
function CityRecovery({
  manifest,
  view,
  name,
  navigate,
}: {
  manifest: Manifest;
  view: ViewState;
  name: string;
  navigate: Navigate;
}) {
  const treeCity = view.tree === null ? null : treeDataset(view.tree);
  const owner = manifest.datasets.find((item) => item.id === treeCity);
  function open(next: Dataset) {
    const ownsTree = view.tree !== null && treeDataset(view.tree) === next.id;
    // Keep a saved release that belongs to the chosen inventory; Explorer validates it and offers
    // the current release only as an explicit recovery action.
    const ownsRelease =
      view.release !== null && (ownsTree || releaseDataset(view.release) === next.id);
    navigate({
      ...view,
      city: next.id,
      release: ownsRelease ? view.release : null,
      tree: ownsTree ? view.tree : null,
    });
  }
  return (
    <main className="recovery">
      <Intro count={manifest.datasets.length} />
      <Notice
        title={`We could not open the inventory “${name}”`}
        tone="recovery"
        text={`This link names an inventory that is not in the atlas.${view.q === "" ? "" : ` Your search “${view.q}” is kept.`} Choose an inventory to continue.`}
        actions={
          owner === undefined
            ? []
            : [{ label: `Open ${owner.city}`, handleAction: () => open(owner) }]
        }
      >
        <LocationPicker datasets={manifest.datasets} selected={null} onChange={open} />
      </Notice>
    </main>
  );
}

type SessionState = { key: string; client: InventoryClient | null; error: string | null };
function useInventory(dataset: Dataset) {
  const [attempt, setAttempt] = useState(0);
  const key = `${datasetKey(dataset)}:${attempt}`;
  const [state, setState] = useState<SessionState | null>(null);
  const [spatial, setSpatial] = useState<{ key: string; error: string | null } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    let client: InventoryClient | null = null;
    void createInventorySession(dataBase, dataset, controller.signal)
      .then((created) => {
        if (!active) {
          created.dispose();
          return;
        }
        client = created;
        setState({ key, client: created, error: null });
        created.subscribeSpatial((error) => {
          if (active) setSpatial({ key, error });
        });
      })
      .catch((error: unknown) => {
        if (active)
          setState({
            key,
            client: null,
            error: error instanceof Error ? error.message : "The inventory could not load.",
          });
      });
    return () => {
      active = false;
      controller.abort();
      client?.dispose();
    };
  }, [dataset, key]);
  const current = state?.key === key ? state : null;
  return {
    key,
    client: current?.client ?? null,
    error: current?.error ?? null,
    spatialRevision: spatial?.key === key ? 1 : 0,
    spatialError: spatial?.key === key ? spatial.error : null,
    retry: () => setAttempt((value) => value + 1),
  };
}

type Opener = { source: Activation; reveal: boolean };
type ExplorerProps = {
  manifest: Manifest;
  dataset: Dataset;
  current: Dataset;
  view: ViewState;
  invalid: InvalidLink;
  navigate: Navigate;
};
function CityExplorer({ manifest, dataset, current, view, invalid, navigate }: ExplorerProps) {
  // The exact index replaces the early map once its first complete result arrives.
  const [handoff, setHandoff] = useState<string | null>(null);
  const preview = useProgressiveMap(dataBase, dataset, handoff !== progressiveMapKey(dataset));
  const scopeKey = `${datasetKey(dataset)}:${view.q}:${view.area?.join(",") ?? ""}`;
  // Records of one map group that no zoom separates. Not part of the link (see docs/ui-components.md).
  const [group, setGroup] = useState<{ scope: string; group: MapGroup } | null>(null);
  const activeGroup = group?.scope === scopeKey ? group.group : null;
  const listKey = `${scopeKey}:${activeGroup === null ? "" : `${activeGroup.id}.${activeGroup.part ?? ""}`}`;
  const [paging, setPaging] = useState({ key: listKey, offset: 0 });
  const offset = paging.key === listKey ? paging.offset : 0;
  const [camera, setCamera] = useState<{
    key: string;
    bounds: Bounds | null;
    zoom: number;
  } | null>(null);
  const viewport =
    camera?.key === datasetKey(dataset) ? camera.bounds : (dataset.viewBounds ?? dataset.bounds);
  const zoom = camera?.key === datasetKey(dataset) ? camera.zoom : 11;
  const previewQuery = useQuery({
    queryKey: ["progressive-map", preview.session, viewport, zoom],
    queryFn: ({ signal }) => {
      if (preview.client === null) throw new Error("Map data is not ready.");
      return viewport === null ? [] : preview.client.query(viewport, zoom, signal);
    },
    enabled: preview.client !== null && handoff !== preview.key,
    gcTime: 0,
    placeholderData: (previous, query) =>
      query?.queryKey[1] === preview.session ? previous : undefined,
  });
  // Search starts at once; it never waits for the optional early map (issue #5).
  const session = useInventory(dataset);
  const request: InventoryQuery = {
    q: view.q,
    area: view.area,
    viewport,
    zoom,
    offset,
    limit: pageSize,
    group: activeGroup,
  };
  const findings = useQuery({
    queryKey: [
      "inventory-query",
      session.key,
      listKey,
      offset,
      viewport,
      zoom,
      session.spatialRevision,
    ],
    queryFn: async ({ signal }) => {
      if (session.client === null) throw new Error("The inventory is not ready.");
      return { ...(await session.client.query(request, signal)), offset };
    },
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === session.key && previousQuery.queryKey[2] === listKey
        ? previous
        : undefined,
    enabled: session.client !== null && (view.area === null || session.spatialRevision > 0),
    gcTime: 60_000,
  });
  if (
    findings.data !== undefined &&
    findings.data.spatialReady !== false &&
    handoff !== preview.key
  )
    setHandoff(preview.key);
  const selectedId =
    view.tree?.startsWith(`${dataset.id}:`) === true
      ? view.tree.slice(dataset.id.length + 1)
      : null;
  // A record from another inventory is never loaded here; the visitor chooses where to go.
  const foreignTree = view.tree !== null && selectedId === null ? view.tree : null;
  const foreignOwner =
    foreignTree === null
      ? undefined
      : manifest.datasets.find((item) => item.id === treeDataset(foreignTree));
  const exactDetails =
    handoff === preview.key ||
    (findings.data !== undefined && findings.data.spatialReady !== false);
  const detail = useQuery({
    queryKey: ["inventory-detail", datasetKey(dataset), view.tree, exactDetails],
    queryFn: ({ signal }) => {
      if (selectedId === null) return null;
      if (exactDetails && session.client !== null) return session.client.detail(selectedId, signal);
      const early = preview.client?.detail(selectedId);
      if (early !== null && early !== undefined) return early;
      return session.client?.detail(selectedId, signal) ?? null;
    },
    enabled:
      selectedId !== null &&
      (session.client !== null || preview.client?.detail(selectedId) != null),
  });
  const [locationMessage, setLocationMessage] = useState<{ key: string; text: string } | null>(
    null,
  );
  /** Moves focus to the results heading once the list that replaced the activator renders. */
  function focusResults() {
    requestAnimationFrame(() => document.getElementById("results-heading")?.focus());
  }
  // After Next or Previous, the new page's first row takes focus once it has rendered.
  const pageFocus = useRef<number | null>(null);
  const shownOffset = findings.isPlaceholderData ? null : (findings.data?.offset ?? null);
  useEffect(() => {
    if (pageFocus.current === null || shownOffset !== pageFocus.current) return;
    pageFocus.current = null;
    const first = document.querySelector<HTMLElement>(".tree-list button");
    first?.scrollIntoView({ block: "start", behavior: "instant" });
    first?.focus({ preventScroll: true });
  }, [shownOffset]);
  const outsideCoverage =
    view.area !== null &&
    (view.area[2] < dataset.bounds[0] ||
      view.area[0] > dataset.bounds[2] ||
      view.area[3] < dataset.bounds[1] ||
      view.area[1] > dataset.bounds[3]);
  const archived = dataset.release !== current.release;
  function update(changes: Partial<ViewState>) {
    navigate({ ...view, release: dataset.release, ...changes });
  }
  const clearSelection: NoticeAction = {
    label: "Clear selection",
    handleAction: () => {
      update({ tree: null });
      focusResults();
    },
  };
  const opener = useRef<{ id: string; source: Activation; reveal: boolean } | null>(null);
  // The panel may remount while its record stays open (exact details replace early ones), so the
  // opener is kept until another record opens; only the first mount may animate.
  const takeOpener = useCallback((id: string): Opener | null => {
    const selected = opener.current;
    if (selected?.id !== id) return null;
    opener.current = { ...selected, reveal: false };
    return selected;
  }, []);
  function openRecord(tree: Summary, source: Activation) {
    const id = summaryKey(tree);
    if (id === view.tree) {
      // Already open: show it again without navigation or motion.
      document.getElementById(`detail-${id}`)?.focus();
      return;
    }
    // Only a pointer opening a closed panel animates; switching records stays immediate.
    opener.current = { id, source, reveal: source.pointer && view.tree === null };
    update({ tree: id });
  }
  function changeCity(next: Dataset) {
    navigate({
      city: next.id,
      release: next.release,
      q: "",
      area: null,
      tree: null,
      canopy: view.canopy,
    });
  }
  // A location answer applies only to the view it was requested from (issue #9).
  const viewKey = JSON.stringify(viewParams(view));
  const latestView = useRef(viewKey);
  const locating = useRef(0);
  useEffect(() => {
    latestView.current = viewKey;
  });
  useEffect(
    () => () => {
      locating.current++;
    },
    [],
  );
  function locate() {
    const token = ++locating.current;
    const requestedFrom = viewKey;
    if (!("geolocation" in navigator)) {
      setLocationMessage({ key: viewKey, text: "Your browser does not provide location access." });
      return;
    }
    const stillWanted = () => token === locating.current && latestView.current === requestedFrom;
    setLocationMessage({ key: viewKey, text: "Finding your location…" });
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (!stillWanted()) return;
        const position: [number, number] = [coords.longitude, coords.latitude];
        const place = inventoryAt(manifest.datasets, position);
        if (place === undefined) {
          setLocationMessage({
            key: requestedFrom,
            text: "You are outside the available inventory extents. Choose an inventory above to explore its records.",
          });
          return;
        }
        const latSpan = 0.0045;
        const lonSpan = latSpan / Math.cos((coords.latitude * Math.PI) / 180);
        const next: ViewState = {
          city: place.id,
          release: place.release,
          q: "",
          area: [
            coords.longitude - lonSpan,
            coords.latitude - latSpan,
            coords.longitude + lonSpan,
            coords.latitude + latSpan,
          ],
          tree: null,
          canopy: view.canopy,
        };
        navigate(next);
        setLocationMessage({
          key: JSON.stringify(viewParams(next)),
          text: "Showing published records around your location.",
        });
      },
      () => {
        if (stillWanted())
          setLocationMessage({
            key: requestedFrom,
            text: "Location was unavailable. You can explore the atlas without sharing it.",
          });
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  }
  const locationText = locationMessage?.key === viewKey ? locationMessage.text : "";
  // Search progress takes the place of the help text under the field, so nothing below moves.
  const searchNote =
    findings.data === undefined &&
    session.error === null &&
    (session.client === null || view.area === null)
      ? `Preparing complete search for ${number.format(dataset.count)} records in ${dataset.city}.`
      : view.area !== null && findings.isPending && session.client !== null
        ? "Preparing exact results for this area. No partial count is shown."
        : findings.data?.spatialReady === false && session.spatialError === null
          ? "All records are searchable. The map is not filtered by your search yet."
          : null;
  const helpText = searchHelp(
    session.client?.profile,
    dataset.city,
    dataset.count,
    new Set(manifest.datasets.map((item) => normalizeText(item.city))),
  );
  // One polite live region for search state. Map movement keeps the text, so it is not re-read.
  const searchStatus =
    session.error !== null
      ? "Records could not load."
      : findings.isError
        ? "The search could not complete."
        : findings.data === undefined
          ? session.client === null
            ? `Preparing search for ${dataset.city}…`
            : "Searching…"
          : `${recordCount(findings.data.total)}${activeGroup === null ? "" : " at this map spot"}${
              view.q === "" ? "" : ` for “${view.q}”`
            }${view.area === null ? "" : " in the selected area"}${
              findings.data.offset === 0
                ? ""
                : `, showing ${number.format(findings.data.offset + 1)}–${number.format(
                    Math.min(findings.data.offset + pageSize, findings.data.total),
                  )}`
            }.`;
  return (
    <main className="atlas" onPointerDownCapture={pressFromPointer}>
      <aside className="sidebar" aria-label="Search and tree records">
        <output className="visually-hidden">{searchStatus}</output>
        <Intro count={manifest.datasets.length} />
        {archived && (
          <Notice
            title="You are viewing a saved release"
            tone="info"
            text="This link keeps the records as they were when it was made. A newer full inventory is available."
            actions={[{ label: "Open full inventory", handleAction: () => changeCity(current) }]}
          />
        )}
        {invalid.area !== undefined && (
          <Notice
            title="The map area in this link could not be read"
            tone="recovery"
            text={`“${invalid.area}” is not a map area. Results cover the whole inventory.`}
            actions={[
              {
                label: "Clear area",
                handleAction: () => {
                  update({ area: null });
                  focusResults();
                },
              },
            ]}
          />
        )}
        {invalid.tree !== undefined && (
          <Notice
            title="The record in this link could not be read"
            tone="recovery"
            text={`“${invalid.tree}” is not a tree record identifier.`}
            actions={[clearSelection]}
          />
        )}
        {foreignTree !== null && (
          <Notice
            title={`This record belongs to ${foreignOwner?.city ?? "another inventory"}`}
            tone="recovery"
            text={`The link selects a record from another inventory than ${dataset.city}.`}
            actions={[
              ...(foreignOwner === undefined
                ? []
                : [
                    {
                      label: `Open it in ${foreignOwner.city}`,
                      handleAction: () =>
                        navigate({
                          city: foreignOwner.id,
                          release: null,
                          q: "",
                          area: null,
                          tree: foreignTree,
                          canopy: view.canopy,
                        }),
                    },
                  ]),
              clearSelection,
            ]}
          />
        )}
        <LocationPicker datasets={manifest.datasets} selected={dataset.id} onChange={changeCity} />
        <div className="search-section">
          <InventorySearch
            scope={session.key}
            query={view.q}
            client={session.client}
            datasets={manifest.datasets}
            onSearch={(q) => {
              update({ q, tree: null });
              // On touch screens the on-screen keyboard would cover the results it just filled.
              if (window.matchMedia("(pointer: coarse)").matches) focusResults();
            }}
            onCity={changeCity}
            help={searchNote ?? helpText}
            busy={searchNote !== null}
          />
          <button className="location-button" onClick={locate}>
            <LocateIcon /> Near me
          </button>
          {locationText !== "" && (
            <p className="small status" aria-live="polite">
              {locationText}
            </p>
          )}
        </div>
        {session.error !== null && (
          <Notice
            title="Records could not load"
            tone="error"
            text={session.error}
            retry={session.retry}
          />
        )}
        {session.spatialError !== null && (
          <Notice
            title="Exact map search could not load"
            tone="error"
            text={`${session.spatialError} Complete text search is still available.`}
            retry={session.retry}
          />
        )}
        {/* Reserves the list's room, so the footer never jumps into view as results arrive. */}
        <div className="results">
          {(session.client !== null || detail.data != null) && (
            <>
              {selectedId !== null && detail.isPending && (
                <p className="loading">Loading selected tree details…</p>
              )}
              {view.tree !== null && detail.isError && (
                <Notice
                  title="Details could not load"
                  tone="error"
                  text={detail.error.message}
                  retry={() => {
                    void detail.refetch();
                  }}
                />
              )}
              {selectedId !== null && detail.isSuccess && detail.data === null && (
                <Notice
                  title="Record not found in this release"
                  tone="recovery"
                  text="This version of the records has no record with the ID in the link."
                  actions={[clearSelection]}
                />
              )}
              {view.tree !== null && detail.data !== undefined && detail.data !== null && (
                <TreeDetails
                  key={treeKey(detail.data)}
                  tree={detail.data}
                  dataset={dataset}
                  takeOpener={takeOpener}
                  close={() => update({ tree: null })}
                />
              )}
              {findings.isError && (
                <Notice
                  title="The search could not complete"
                  tone="error"
                  text={findings.error.message}
                  retry={() => {
                    void findings.refetch();
                  }}
                />
              )}
              <div className="results-heading">
                <h2 id="results-heading" tabIndex={-1}>
                  {findings.data === undefined
                    ? "Searching…"
                    : `${recordCount(findings.data.total)}${activeGroup === null ? "" : " at this map spot"}`}
                </h2>
                {(view.q !== "" || view.area !== null) && (
                  <button
                    className="text-button"
                    onClick={() => {
                      update({ q: "", area: null, tree: null });
                      focusResults();
                    }}
                  >
                    Clear filters
                  </button>
                )}
              </div>
              <p className="small result-scope">
                {activeGroup !== null
                  ? "Too close together for the map to separate"
                  : view.area === null
                    ? "Across this published inventory"
                    : "Inside your selected map area"}
                {view.q !== "" && (
                  <>
                    {" "}
                    · “<bdi>{view.q}</bdi>”
                  </>
                )}
              </p>
              {activeGroup !== null && (
                <button
                  className="text-button"
                  onClick={() => {
                    setGroup(null);
                    focusResults();
                  }}
                >
                  Show all results
                </button>
              )}
              {outsideCoverage ? (
                <Notice
                  title="Outside this inventory’s extent"
                  tone="info"
                  text="The selected area lies beyond the published records."
                  actions={[
                    {
                      label: "Clear area",
                      handleAction: () => {
                        update({ area: null, tree: null });
                        focusResults();
                      },
                    },
                  ]}
                />
              ) : findings.data?.total === 0 ? (
                <Notice
                  title={
                    view.q !== "" ? (
                      <>
                        No records match “<bdi>{view.q}</bdi>”
                      </>
                    ) : activeGroup === null && view.area !== null ? (
                      "No records in this area"
                    ) : (
                      "No records"
                    )
                  }
                  tone="info"
                  text={`${
                    view.q === ""
                      ? ""
                      : "Search looks in species, place names and tags, not addresses or landmarks. To explore a place, move the map and choose Search this area. "
                  }A missing record does not mean there is no tree.`}
                  actions={[
                    ...(view.q === ""
                      ? []
                      : [
                          {
                            label: "Clear search",
                            handleAction: () => {
                              update({ q: "", tree: null });
                              focusResults();
                            },
                          },
                        ]),
                    ...(view.area === null
                      ? []
                      : [
                          {
                            label: "Clear area",
                            handleAction: () => {
                              update({ area: null, tree: null });
                              focusResults();
                            },
                          },
                        ]),
                  ]}
                />
              ) : (
                findings.data !== undefined && (
                  <TreeList
                    trees={findings.data.items}
                    total={findings.data.total}
                    offset={findings.data.offset}
                    selected={view.tree}
                    onPage={(next) => {
                      pageFocus.current = next;
                      setPaging({ key: listKey, offset: next });
                    }}
                    onSelect={openRecord}
                  />
                )
              )}
            </>
          )}
        </div>
        <footer className="source-footer">
          <h2>About the {dataset.city} records</h2>
          <p>{dataset.coverage}</p>
          {dataset.locatedCount !== undefined && dataset.locatedCount < dataset.count && (
            <p>
              {number.format(dataset.count - dataset.locatedCount)} records have no recorded
              position. They are in the list but not on the map.
            </p>
          )}
          <p className="source-links">
            <a href={dataset.sourceUrl}>{dataset.attribution} ↗</a>
            <a href={dataset.licenseUrl}>{dataset.license}</a>
          </p>
          <details>
            <summary>Source notes</summary>
            <div className="source-notes-body">
              <p>
                {number.format(dataset.count)} records, retrieved{" "}
                {new Date(dataset.fetchedAt).toLocaleDateString("en-GB")}. Version{" "}
                <code>{dataset.release}</code>. Measurements the source does not give stay unknown,
                and records may come from different survey dates.
              </p>
              <p>
                The dashed line on the map encloses the records. It does not mean every tree inside
                it is recorded.
              </p>
              <p>
                Canopy is the Copernicus Street Tree Layer 2021: tree-covered areas with no species
                or individual trees, loaded live and not tied to this version of the records.
              </p>
              <p>
                Map tiles come from OpenStreetMap and canopy from the Copernicus Land Monitoring
                Service. Showing these layers sends map-area requests to them.
              </p>
            </div>
          </details>
        </footer>
      </aside>
      <MapRegion city={dataset.id}>
        {(TreeMap) => (
          <TreeMap
            dataset={dataset}
            markers={
              findings.data?.spatialReady === false
                ? (previewQuery.data ?? [])
                : (findings.data?.markers ?? previewQuery.data ?? [])
            }
            aggregated={findings.data?.mapAggregated ?? false}
            preview={
              (findings.data === undefined || findings.data.spatialReady === false) &&
              previewQuery.data !== undefined
            }
            loading={
              session.error === null &&
              findings.data === undefined &&
              previewQuery.data === undefined
            }
            updating={findings.data !== undefined ? findings.isFetching : previewQuery.isFetching}
            selectedTree={view.tree !== null ? (detail.data ?? null) : null}
            canopy={view.canopy}
            onCanopy={(canopy) => update({ canopy })}
            area={view.area}
            onSelect={openRecord}
            onArea={(area) => update({ area, tree: null })}
            onViewport={(bounds, nextZoom) =>
              setCamera({ key: datasetKey(dataset), bounds, zoom: nextZoom })
            }
            onGroup={(next) => {
              setGroup({ scope: scopeKey, group: next });
              focusResults();
            }}
            earlyMapError={
              findings.data === undefined && (preview.error !== null || previewQuery.isError)
            }
            onRetryEarlyMap={() => preview.retry()}
          />
        )}
      </MapRegion>
    </main>
  );
}

function TreeList({
  trees,
  total,
  offset,
  selected,
  onSelect,
  onPage,
}: {
  trees: readonly Summary[];
  total: number;
  offset: number;
  selected: string | null;
  onSelect: (tree: Summary, source: Activation) => void;
  onPage: (offset: number) => void;
}) {
  return (
    <>
      <ul className="tree-list" aria-label="Tree records">
        {trees.map((tree) => (
          <li key={summaryKey(tree)}>
            <button
              id={`record-${summaryKey(tree)}`}
              aria-pressed={selected === summaryKey(tree)}
              onClick={(event) =>
                onSelect(tree, activation(event.currentTarget, event.nativeEvent))
              }
            >
              <span className="list-leaf" aria-hidden="true">
                <LeafIcon />
              </span>
              <span>
                <strong>{treeTitle(tree)}</strong>
                {treeLatin(tree) !== null && <small>{treeLatin(tree)}</small>}
                <small>
                  {tree.location ?? `Source record ${tree.sourceId}`}
                  {tree.tag !== null ? ` · Tag ${tree.tag}` : ""}
                </small>
              </span>
              <ChevronIcon />
            </button>
          </li>
        ))}
      </ul>
      {total > pageSize && (
        <nav className="pagination" aria-label="Results pages">
          <button disabled={offset === 0} onClick={() => onPage(Math.max(0, offset - pageSize))}>
            Previous
          </button>
          <span>
            {number.format(offset + 1)}–{number.format(Math.min(offset + trees.length, total))} of{" "}
            {number.format(total)}
          </span>
          <button
            disabled={offset + trees.length >= total}
            onClick={() => onPage(offset + pageSize)}
          >
            Next
          </button>
        </nav>
      )}
    </>
  );
}

function known(value: Tree["height"]): string | null {
  return value.kind === "unknown" ? null : measurementLabel(value);
}

/** Programmatic focus after a pointer click is not :focus-visible; mark the map so its ring shows. */
function returnFocus(target: HTMLElement | null) {
  if (target === null) return;
  if (target.classList.contains("map")) {
    target.dataset["returnedFocus"] = "";
    target.addEventListener("blur", () => delete target.dataset["returnedFocus"], { once: true });
  }
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: "nearest", behavior: "instant" });
}

function TreeDetails({
  takeOpener,
  tree,
  dataset,
  close,
}: {
  takeOpener: (id: string) => Opener | null;
  tree: Tree;
  dataset: Dataset;
  close: () => void;
}) {
  const selection = treeKey(tree);
  const section = useRef<HTMLElement>(null);
  // Only recorded values get a row; the rest are named once on one line.
  const facts: [string, string | null][] = [
    ["Height", known(tree.height)],
    ["Crown diameter", known(tree.crown)],
    ["Trunk circumference", known(tree.circumference)],
    [
      "Planted",
      tree.plantingYear === null
        ? null
        : `${tree.plantingYear}${tree.plantingEstimated ? " (estimated)" : ""}`,
    ],
    ["Age", tree.age],
    ["Observed", tree.observedAt],
    [
      "Status",
      tree.status === "unknown" && tree.sourceStatus === undefined ? null : statusLabel(tree),
    ],
    ["Tag", tree.tag],
  ];
  const recorded = facts.filter((fact): fact is [string, string] => fact[1] !== null);
  const missing = facts.filter(([, value]) => value === null).map(([label]) => label.toLowerCase());
  const returnTo = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const heading = document.getElementById(`detail-${selection}`);
    heading?.focus({ preventScroll: true });
    // Bring the panel's heading and first facts into view, not just its top edge (phones).
    const panel = section.current;
    const scroller = panel?.closest(".sidebar")?.getBoundingClientRect();
    const top = panel?.getBoundingClientRect().top ?? 0;
    const viewTop = Math.max(0, scroller?.top ?? 0);
    const viewBottom = Math.min(innerHeight, scroller?.bottom ?? innerHeight);
    if (top < viewTop || top > viewTop + (viewBottom - viewTop) * 0.4)
      panel?.scrollIntoView({ block: "start", behavior: "instant" });
    const opened = takeOpener(selection);
    if (section.current && opened) {
      returnTo.current = opened.source.element;
      if (opened.reveal) revealFromTrigger(section.current, opened.source);
    }
  }, [takeOpener, selection]);
  function closeDetails() {
    const trigger = returnTo.current?.isConnected
      ? returnTo.current
      : document.getElementById(`record-${selection}`);
    const target = trigger ?? document.getElementById("tree-search");
    close();
    // After the panel is gone, so the activator is scrolled into view where it now sits.
    requestAnimationFrame(() => returnFocus(target));
  }
  return (
    <section ref={section} className="tree-detail" aria-label="Selected tree details">
      <div className="detail-heading">
        <span className="eyebrow">Tree record</span>
        <button onClick={closeDetails} aria-label="Close tree details">
          <CloseIcon />
        </button>
      </div>
      <h2 id={`detail-${selection}`} tabIndex={-1}>
        {treeTitle(tree)}
      </h2>
      {tree.qualityNotes !== undefined && tree.qualityNotes.length > 0 && (
        <div className="source-quality">
          <strong>Source quality note</strong>
          <ul>
            {tree.qualityNotes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      )}
      {treeLatin(tree) !== null && <p className="latin">{treeLatin(tree)}</p>}
      {recorded.length > 0 && (
        <dl>
          {recorded.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {missing.length > 0 && (
        <p className="small not-recorded">Not recorded: {missing.join(", ")}.</p>
      )}
      <p className="small">
        {tree.location ?? dataset.city} ·{" "}
        {tree.position === null
          ? "Location not recorded"
          : `${tree.position[1].toFixed(5)}, ${tree.position[0].toFixed(5)}`}
      </p>
      <p className="small">
        Source ID {tree.sourceId} ·{" "}
        {tree.idScope === "stable"
          ? "the publisher keeps this ID"
          : "this ID holds for this version of the records only"}
      </p>
    </section>
  );
}
