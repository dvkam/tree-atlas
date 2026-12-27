import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { loadDataset, loadManifest } from "./catalog.ts";
import { cityDirectory } from "./city-directory.ts";
import { CityExplorer } from "./city-explorer.tsx";
import { loadPlaces, resolvePlace } from "./places.ts";
import type { Catalogue } from "./places.ts";
import { parseView } from "./navigation.ts";
import type { Dataset } from "./domain.ts";
import { projectUrl, useAtlasController } from "./interaction-api.ts";
import type { AtlasHandlerOutcome, AtlasSnapshot } from "./interaction-api.ts";
import { LocationPicker } from "./location-picker.tsx";
import { defaultCity, releaseDataset, treeDataset, useView } from "./navigation.ts";
import type { Navigate, ViewState } from "./navigation.ts";
import { Intro, Notice } from "./notice.tsx";
import { pageSize } from "./use-results.ts";

const dataBase = new URL("data/", document.baseURI).href;
function clearExplorerSnapshot(current: AtlasSnapshot): AtlasSnapshot {
  return {
    ...current,
    archivedRelease: false,
    activeCity: null,
    activeRelease: null,
    sourceNotesOpen: false,
    links: { project: projectUrl },
    session: { ready: false, loading: false, error: null, spatialError: null },
    search: { draft: "", open: false, highlightedKey: null, cityMatches: 0, choices: [] },
    results: { total: 0, offset: 0, limit: pageSize, loading: false, error: null, items: [] },
    detail: { selectedKey: null, loading: false, error: null, tree: null },
    group: { active: null, total: 0 },
    map: {
      ...current.map,
      ready: false,
      earlyMapError: false,
      preview: false,
      filterReady: false,
      aggregated: false,
      viewport: null,
      area: null,
      canSearchArea: false,
      hasViewBounds: false,
      hoveredTreeKey: null,
      size: null,
      markerCount: 0,
      markers: [],
    },
    location: { busy: false, message: null },
  };
}

export function App() {
  const controller = useAtlasController();
  const [resetToken, setResetToken] = useState(0);
  const manifest = useQuery({
    queryKey: ["manifest", dataBase],
    queryFn: ({ signal }) =>
      import.meta.env.VITE_INVENTORY_API === "1"
        ? loadPlaces(
            dataBase,
            parseView(Object.fromEntries(new URLSearchParams(location.search))).view.city,
            signal,
          )
        : loadManifest(dataBase, signal),
  });

  const handleRetryCatalogue = useEffectEvent(async (): Promise<AtlasHandlerOutcome> => {
    const result = await manifest.refetch();
    if (result.isError) {
      return {
        ok: false,
        code: "execution_failed",
        message: result.error.message || "The catalogue could not load.",
      };
    }
    return { ok: true, waitForRender: true };
  });

  const handleResetHomeFallback = useEffectEvent(() => {
    window.location.assign(window.location.pathname);
  });

  useEffect(() => {
    if (manifest.isPending) {
      controller.updateState((current) => ({
        ...clearExplorerSnapshot(current),
        phase: "loading",
        availableCities: [],
      }));
      return;
    }
    if (manifest.isError) {
      controller.updateState((current) => ({
        ...clearExplorerSnapshot(current),
        phase: "error",
        availableCities: [],
      }));
      return;
    }
    if (manifest.data !== undefined) {
      const availableCities = manifest.data.datasets.map((dataset) => dataset.id);
      controller.updateState((current) => ({
        ...current,
        availableCities,
      }));
    }
  }, [controller, manifest.data, manifest.isError, manifest.isPending]);

  useEffect(
    () =>
      controller.registerHandlers({
        "app.resetHome": () => handleResetHomeFallback(),
        "link.open": ({ target }) => {
          const href = controller.getState().links[target];
          if (href === undefined || !/^https?:\/\//iu.test(href)) {
            return { ok: false, code: "unavailable", message: "This link is not available." };
          }
          if (target === "community") {
            const download = document.createElement("a");
            download.href = href;
            download.download = (controller.getState().activeRelease ?? "community") + ".json";
            download.click();
          } else window.location.assign(href);
          return { ok: true };
        },
        ...(manifest.isError ? { "catalogue.retry": () => handleRetryCatalogue() } : {}),
      }),
    [controller, manifest.isError],
  );

  return (
    <>
      <header className="masthead">
        <a
          className="brand"
          href={window.location.pathname}
          onClick={(event) => {
            if (
              event.metaKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.altKey ||
              event.button !== 0
            ) {
              return;
            }
            event.preventDefault();
            void controller.dispatch({ type: "app.resetHome" }, { source: "human" });
          }}
        >
          <span className="brand-mark" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          Tree Atlas
        </a>
        <span className="pilot-badge">PUBLIC TREE INVENTORIES</span>
        <a href={projectUrl} className="about-link">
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
            retryAction={{ type: "catalogue.retry" }}
          />
        </main>
      )}
      {manifest.data !== undefined && (
        <Explorer
          key={resetToken}
          manifest={manifest.data}
          onResetHome={() => setResetToken((value) => value + 1)}
        />
      )}
    </>
  );
}

/** Restore focus when history navigation or a link recovery removes the active control. */
function useFocusAfterNavigation(navigate: Navigate): Navigate {
  const cancel = useRef<(() => void) | null>(null);
  const restore = useCallback(() => {
    cancel.current?.();
    const origin = document.activeElement;
    const started = performance.now();
    const observer = new MutationObserver(attempt);
    let frame = requestAnimationFrame(attempt);
    function stop() {
      cancel.current = null;
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener("focusin", stop);
    }
    function attempt() {
      const active = document.activeElement;
      if (active && active !== document.body && active.isConnected) {
        // Wait for the old view to leave, but respect a new focus choice while data loads.
        if (active === origin && performance.now() - started < 1000)
          frame = requestAnimationFrame(attempt);
        else stop();
        return;
      }
      const target = document.querySelector<HTMLElement>(
        '.tree-detail h2, main:not([aria-busy="true"]) .notice h2[tabindex], #results-heading',
      );
      if (target !== null) {
        stop();
        target.focus();
        return;
      }
      // A slow release can outlive a timer. Wait for its content without polling every frame.
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributeFilter: ["aria-busy"],
      });
    }
    document.addEventListener("focusin", stop);
    cancel.current = stop;
  }, []);

  useEffect(() => {
    addEventListener("popstate", restore);
    return () => {
      cancel.current?.();
      removeEventListener("popstate", restore);
    };
  }, [restore]);

  return (next, options) => {
    if (document.activeElement?.closest(".notice")) restore();
    return navigate(next, options);
  };
}

function Explorer({ manifest, onResetHome }: { manifest: Catalogue; onResetHome: () => void }) {
  const controller = useAtlasController();
  const [view, changeView, invalid, canonical] = useView();
  const navigate = useFocusAfterNavigation(changeView);
  const current = manifest.datasets.find((item) => item.id === view.city);
  const archived = view.release !== null && view.release !== current?.release;
  const selected =
    current && !("file" in current) && !archived && invalid.release === undefined
      ? current
      : undefined;
  const descriptor = useQuery({
    queryKey: ["current-release", selected?.id, selected?.release, selected?.sha256],
    queryFn: ({ signal }) => {
      if (!selected) throw Error("No inventory selected.");
      return resolvePlace(dataBase, selected, signal);
    },
    enabled: selected !== undefined,
  });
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
    if (!canonical && clean) void navigate(view, { replace: true });
  });

  // A saved release named under another inventory, e.g. a record link with a misspelt city.
  const releaseOwner =
    view.release === null
      ? undefined
      : manifest.datasets.find((item) => item.id === releaseDataset(view.release ?? ""));

  const canOpenCurrentRelease =
    current !== undefined &&
    invalid.city === undefined &&
    (invalid.release !== undefined || (archived && archive.isError));
  const canOpenReleaseOwner =
    current !== undefined &&
    invalid.city === undefined &&
    archived &&
    archive.isError &&
    releaseOwner !== undefined &&
    releaseOwner.id !== current.id;

  const handleResetHome = useEffectEvent(async (): Promise<AtlasHandlerOutcome> => {
    await navigate({
      city: defaultCity,
      q: "",
      area: null,
      tree: null,
      release: null,
      canopy: false,
    });
    onResetHome();
    return { ok: true, waitForRender: true };
  });

  const handleOpenCurrentRelease = useEffectEvent(async (): Promise<AtlasHandlerOutcome> => {
    if (current === undefined) {
      return {
        ok: false,
        code: "unavailable",
        message: "No current release is available for this city.",
      };
    }
    await navigate({ ...view, release: current.release, tree: null });
    return { ok: true, waitForRender: true };
  });

  const handleOpenReleaseOwner = useEffectEvent(async (): Promise<AtlasHandlerOutcome> => {
    if (releaseOwner === undefined || current === undefined || releaseOwner.id === current.id) {
      return {
        ok: false,
        code: "unavailable",
        message: "No owning city is available for this release.",
      };
    }
    await navigate({
      ...view,
      city: releaseOwner.id,
      area: null,
      tree: view.tree !== null && treeDataset(view.tree) === releaseOwner.id ? view.tree : null,
    });
    return { ok: true, waitForRender: true };
  });

  useEffect(
    () =>
      controller.registerHandlers({
        "app.resetHome": () => handleResetHome(),
        ...(canOpenCurrentRelease
          ? { "release.openCurrent": () => handleOpenCurrentRelease() }
          : {}),
        ...(canOpenReleaseOwner ? { "release.openOwner": () => handleOpenReleaseOwner() } : {}),
      }),
    [canOpenCurrentRelease, canOpenReleaseOwner, controller],
  );

  // A rollback can temporarily omit a registered city while its pinned archive remains.
  // Never pick a replacement inventory or infer a release from an unpinned link.
  const missingCity = current === undefined && (!archived || archive.isError);
  const nonReadyPhase =
    invalid.city !== undefined || missingCity
      ? ("unavailable_city" as const)
      : invalid.release !== undefined || (archived && archive.isError)
        ? ("unavailable_release" as const)
        : selected && descriptor.isError
          ? ("error" as const)
          : (selected && descriptor.isPending) || (archived && archive.isPending)
            ? ("loading" as const)
            : null;

  useEffect(() => {
    if (nonReadyPhase === null) return;
    controller.updateState((state) => ({
      ...clearExplorerSnapshot(state),
      phase: nonReadyPhase,
      availableCities: manifest.datasets.map((dataset) => dataset.id),
      view,
      invalidLink: invalid,
    }));
  }, [controller, invalid, manifest.datasets, nonReadyPhase, view]);

  if (invalid.city !== undefined)
    return <CityRecovery manifest={manifest} view={view} name={invalid.city} navigate={navigate} />;
  const dataset = archived
    ? archive.data
    : current && "file" in current
      ? current
      : descriptor.data;
  if (missingCity)
    return (
      <main className="page-notice">
        <Notice
          title="This inventory is unavailable"
          tone="error"
          text="Choose another location from the atlas home page."
        />
      </main>
    );
  if (invalid.release !== undefined && current !== undefined)
    return (
      <main className="page-notice">
        <Notice
          title="This saved release link is malformed"
          tone="recovery"
          text={`“${invalid.release}” is not a release identifier. We have not substituted newer records.`}
          actions={[{ label: "Open the current release", action: { type: "release.openCurrent" } }]}
        />
      </main>
    );
  if (selected && descriptor.isError)
    return (
      <main className="page-notice">
        <Notice
          title="This inventory is unavailable"
          tone="error"
          text={descriptor.error.message}
          retryAction={{ type: "app.reload" }}
        />
      </main>
    );
  if (selected && descriptor.isPending)
    return (
      <main className="page-notice" aria-busy="true">
        <Notice title="Opening the inventory" tone="info" text={selected.city} />
      </main>
    );
  if (archived && archive.isPending)
    return (
      <main className="page-notice" aria-busy="true">
        <Notice
          title="Opening the saved release"
          tone="info"
          text="Loading the records as they were when this link was made…"
        />
      </main>
    );
  if (archived && archive.isError && current !== undefined)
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
                    action: { type: "release.openOwner" } as const,
                  },
                ]),
            { label: "Open the current release", action: { type: "release.openCurrent" } },
          ]}
        />
      </main>
    );
  if (dataset === undefined) return null;
  return (
    <CityExplorer
      dataBase={dataBase}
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
  manifest: Catalogue;
  view: ViewState;
  name: string;
  navigate: Navigate;
}) {
  const controller = useAtlasController();
  const treeCity = view.tree === null ? null : treeDataset(view.tree);
  const owner = manifest.datasets.find((item) => item.id === treeCity);

  const handleSelectCity = useEffectEvent(
    async (cityId: Dataset["id"]): Promise<AtlasHandlerOutcome> => {
      const next = manifest.datasets.find((item) => item.id === cityId);
      if (next === undefined) {
        return {
          ok: false,
          code: "not_found",
          message: `Inventory "${cityId}" is not available.`,
        };
      }
      const ownsTree = view.tree !== null && treeDataset(view.tree) === next.id;
      // Keep a saved release that belongs to the chosen inventory; Explorer validates it and offers
      // the current release only as an explicit recovery action.
      const ownsRelease =
        view.release !== null && (ownsTree || releaseDataset(view.release) === next.id);
      await navigate({
        ...view,
        city: next.id,
        release: ownsRelease ? view.release : null,
        tree: ownsTree ? view.tree : null,
      });
      return { ok: true, waitForRender: true };
    },
  );

  useEffect(
    () =>
      controller.registerHandlers({
        "city.select": (action) => handleSelectCity(action.city),
      }),
    [controller],
  );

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
            : [
                {
                  label: `Open ${owner.city}`,
                  action: { type: "city.select", city: owner.id },
                },
              ]
        }
      >
        <LocationPicker directory={cityDirectory(manifest.datasets)} selected={null} />
      </Notice>
    </main>
  );
}
