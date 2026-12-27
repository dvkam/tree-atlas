import { communityLink } from "./catalog.ts";
import { useEffect, useMemo } from "react";
import { cityDirectory } from "./city-directory.ts";
import { countyRelease } from "./related-inventories.ts";
import { CommunitySearch } from "./community-search.tsx";
import { treeKey } from "./domain.ts";
import { projectUrl, useAtlasController } from "./interaction-api.ts";
import { InventorySearch } from "./inventory-search.tsx";
import { LocationButton } from "./location-button.tsx";
import { LocationPicker } from "./location-picker.tsx";
import { MapRegion } from "./map-region.tsx";
import { Intro, Notice } from "./notice.tsx";
import type { NoticeAction } from "./notice.tsx";
import { number, recordCount } from "./record-format.ts";
import { searchHelp } from "./search-profile.ts";
import { SearchResults } from "./search-results.tsx";
import { SourceFooter } from "./source-footer.tsx";
import { TreeDetails } from "./tree-details.tsx";
import { pressFromPointer } from "./trigger-motion.ts";
import { useExplorerNavigation } from "./use-explorer-navigation.ts";
import type { ExplorerProps } from "./use-explorer-navigation.ts";
import { useInventory } from "./use-inventory.ts";
import { focusResults, pageSize } from "./use-results.ts";

const clearSelection: NoticeAction = {
  label: "Clear selection",
  action: { type: "detail.close" },
};

/** Publish one consistent view with its results and selection, including during location changes. */
function useExplorerSnapshot(
  { manifest, dataset, view, invalid, current }: ExplorerProps,
  { session, findings, detail, activeGroup, offset, selectedId }: ReturnType<typeof useInventory>,
) {
  const controller = useAtlasController();
  const availableCities = useMemo(() => manifest.datasets.map((d) => d.id), [manifest.datasets]);
  const archived = dataset.release !== current?.release;
  useEffect(() => {
    controller.updateState((currentState) => ({
      ...currentState,
      phase: "ready",
      availableCities,
      view,
      invalidLink: invalid,
      archivedRelease: archived,
      activeCity: dataset.id,
      activeRelease: dataset.release,
      links: {
        ...currentState.links,
        project: projectUrl,
        source: dataset.sourceUrl,
        license: dataset.licenseUrl,
        ...(dataset.communitySha256 ? { community: communityLink(dataset.release) } : {}),
      },
      session: {
        ready: session.client !== null,
        loading: session.client === null && session.error === null,
        error: session.error,
        spatialError: session.spatialError,
      },
      results: {
        total: findings.data?.total ?? 0,
        offset,
        limit: pageSize,
        loading: findings.isPending || findings.isFetching,
        error: findings.isError ? findings.error.message : null,
        items: findings.data?.items ?? [],
      },
      detail: {
        selectedKey: view.tree,
        loading: selectedId !== null && (detail.isPending || detail.isPlaceholderData),
        error: detail.isError ? detail.error.message : null,
        tree: view.tree !== null ? (detail.data ?? null) : null,
      },
      group: {
        active: activeGroup,
        total: activeGroup === null ? 0 : (findings.data?.total ?? 0),
      },
    }));
  }, [
    activeGroup,
    archived,
    controller,
    dataset.id,
    dataset.release,
    dataset.sourceUrl,
    dataset.licenseUrl,
    dataset.communitySha256,
    detail.data,
    detail.error,
    detail.isError,
    detail.isPending,
    detail.isPlaceholderData,
    findings.data,
    findings.error,
    findings.isError,
    findings.isFetching,
    findings.isPending,
    invalid,
    availableCities,
    offset,
    selectedId,
    session.client,
    session.error,
    session.spatialError,
    view,
  ]);
}

export function CityExplorer(props: ExplorerProps & { dataBase: string }) {
  const { manifest, dataset, view, invalid, navigate, dataBase } = props;
  const directory = useMemo(() => cityDirectory(manifest.datasets), [manifest.datasets]);
  const inventory = useInventory(dataBase, dataset, view);
  const { archived, foreignTree, foreignOwner, update, changeCity, takeOrigin } =
    useExplorerNavigation(props, inventory.detail.data != null);
  useExplorerSnapshot(props, inventory);
  const {
    session,
    preview,
    previewQuery,
    findings,
    activeGroup,
    openGroup,
    selectedId,
    detail,
    onViewport,
  } = inventory;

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
  const cityTerms = useMemo(
    () => new Set(directory.cities.flatMap((item) => item.names)),
    [directory],
  );
  const helpText = searchHelp(session.client?.profile, dataset.city, dataset.count, cityTerms);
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
        {archived && props.current === undefined && (
          <Notice
            title="You are viewing a saved release"
            tone="info"
            text={`${dataset.city} is missing from the current catalogue. This link opens the original records.`}
          />
        )}
        {archived && props.current !== undefined && (
          <Notice
            title="You are viewing a saved release"
            tone="info"
            text="This link keeps the records as they were when it was made. A newer full inventory is available."
            actions={[{ label: "Open full inventory", action: { type: "release.openCurrent" } }]}
          />
        )}
        {invalid.area !== undefined && (
          <Notice
            title="The map area in this link could not be read"
            tone="recovery"
            text={`“${invalid.area}” is not a map area. Results cover the whole inventory.`}
            actions={[{ label: "Clear area", action: { type: "filters.clearArea" } }]}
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
                      action: { type: "tree.openForeignOwner" } as const,
                    },
                  ]),
              clearSelection,
            ]}
          />
        )}
        <LocationPicker directory={directory} selected={dataset.id} archived={archived} />
        <div className="search-section">
          <InventorySearch
            scope={session.key}
            query={view.q}
            client={session.client}
            directory={directory}
            onSearch={(q) => {
              void update({ q, tree: null });
              // On touch screens the on-screen keyboard would cover the results it just filled.
              if (window.matchMedia("(pointer: coarse)").matches) focusResults();
            }}
            onCity={(next) => {
              void changeCity(next);
            }}
            help={searchNote ?? helpText}
            busy={searchNote !== null}
          />
          <LocationButton manifest={manifest} view={view} navigate={navigate} />
          {dataset.release === countyRelease && <CommunitySearch query={view.q} />}
        </div>
        {session.error !== null && (
          <Notice
            title="Records could not load"
            tone="error"
            text={session.error}
            retryAction={{ type: "session.retry" }}
          />
        )}
        {import.meta.env.VITE_INVENTORY_API === "1" && session.fallback && (
          <output className="source-fallback">
            Online search is unavailable. Using the published files for this version.
          </output>
        )}
        {session.spatialError !== null && (
          <Notice
            title="Exact map search could not load"
            tone="error"
            text={`${session.spatialError} Complete text search is still available.`}
            retryAction={{ type: "session.retry" }}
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
                  retryAction={{ type: "detail.retry" }}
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
                  takeOrigin={takeOrigin}
                />
              )}
              <SearchResults
                page={findings.data}
                error={findings.isError ? findings.error.message : null}
                view={view}
                bounds={dataset.bounds}
                inGroup={activeGroup !== null}
              />
            </>
          )}
        </div>
        <SourceFooter dataset={dataset} />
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
            filterReady={findings.data !== undefined && findings.data.spatialReady !== false}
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
            area={view.area}
            onArea={(area) => update({ area, tree: null })}
            onViewport={onViewport}
            onGroup={openGroup}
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
