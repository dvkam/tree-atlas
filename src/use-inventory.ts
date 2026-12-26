import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import type { Bounds, Dataset } from "./domain.ts";
import { useAtlasController } from "./interaction-api.ts";
import type { AtlasHandlerOutcome } from "./interaction-api.ts";
import { retireInventory } from "./inventory-cache.ts";
import { createInventorySession } from "./inventory-client.ts";
import type { InventoryClient } from "./inventory-client.ts";
import type { ViewState } from "./navigation.ts";
import { progressiveMapKey, useProgressiveMap } from "./use-progressive-map.ts";
import { useResults } from "./use-results.ts";

function datasetKey(dataset: Dataset): string {
  return `${dataset.id}:${dataset.release}:${dataset.sha256}`;
}

// An API cluster token is valid only for the client that issued it.
const apiBuild = import.meta.env.VITE_INVENTORY_API === "1";
let nextClient = 0;
function clientIdentity() {
  return ++nextClient;
}

type SessionState = {
  identity?: number;
  fallback?: boolean;
  scope: { key: string };
  client: InventoryClient | null;
  error: string | null;
  /** Undefined until the worker reports success (null) or failure (message). */
  spatialError?: string | null;
};

function useInventorySession(dataBase: string, dataset: Dataset) {
  const [attempt, setAttempt] = useState(0);
  // A → B → A may reuse cached results for A, never the disposed worker or its spatial status.
  const scope = useMemo(() => ({ key: `${datasetKey(dataset)}:${attempt}` }), [dataset, attempt]);
  const [state, setState] = useState<SessionState | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void createInventorySession(dataBase, dataset, signal)
      .then((client) => {
        if (signal.aborted) return;
        const ready = { scope, client, error: null, identity: apiBuild ? clientIdentity() : 0 };
        setState(ready);
        let fallback = false;
        if (apiBuild)
          client.subscribeFallback?.(() => {
            if (signal.aborted) return;
            fallback = true;
            // The local worker has its own geometry lifecycle and unrelated cluster IDs.
            setState({ ...ready, fallback });
          });
        client.subscribeSpatial((spatialError) => {
          if (!signal.aborted) setState({ ...ready, fallback, spatialError });
        });
      })
      .catch((error: unknown) => {
        if (!signal.aborted)
          setState({
            scope,
            client: null,
            error: error instanceof Error ? error.message : "The inventory could not load.",
          });
      });
    // The client abort handler disposes the worker, pending requests and spatial listeners.
    return () => controller.abort();
  }, [dataBase, dataset, scope]);
  const current = state?.scope === scope ? state : null;
  return {
    key: apiBuild
      ? JSON.stringify([scope.key, current?.identity, current?.fallback === true])
      : scope.key,
    fallback: apiBuild && current?.fallback === true,
    client: current?.client ?? null,
    error: current?.error ?? null,
    spatialRevision: current?.spatialError === undefined ? 0 : 1,
    spatialError: current?.spatialError ?? null,
    retry: () => setAttempt((value) => value + 1),
  };
}

/** Keep the preview independent of search and retire it only after the first exact result. */
export function useInventory(dataBase: string, dataset: Dataset, view: ViewState) {
  const controller = useAtlasController();
  const releaseKey = datasetKey(dataset);
  const [handoff, setHandoff] = useState<string | null>(null);
  const session = useInventorySession(dataBase, dataset);
  // A healthy service returns exact markers with the result page. Downloading a
  // separate preview would compete with it, especially on a single mobile link.
  const preview = useProgressiveMap(
    dataBase,
    dataset,
    (!apiBuild || session.fallback) && handoff !== progressiveMapKey(dataset),
  );
  const [camera, setCamera] = useState<{
    key: string;
    bounds: Bounds | null;
    zoom: number;
  } | null>(null);
  const viewport =
    camera?.key === releaseKey ? camera.bounds : (dataset.viewBounds ?? dataset.bounds);
  const zoom = camera?.key === releaseKey ? camera.zoom : 11;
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

  const cache = useQueryClient();
  const sessionKey = session.key;
  useEffect(() => {
    if (!apiBuild) return;
    // Wait until query observers have moved to their new keys.
    return () => queueMicrotask(() => retireInventory(cache, sessionKey));
  }, [cache, sessionKey]);
  const { findings, activeGroup, offset, openGroup } = useResults(
    apiBuild ? session.key : releaseKey,
    session,
    view,
    // The first service page can answer before Leaflet reports its camera.
    // Avoid a full-bounds grid that would immediately be replaced. The worker
    // and progressive preview still use their original initial view.
    apiBuild && !session.fallback && camera?.key !== releaseKey ? null : viewport,
    zoom,
  );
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
  const exactDetails =
    handoff === preview.key ||
    (findings.data !== undefined && findings.data.spatialReady !== false);
  const detailScope = apiBuild ? session.key : releaseKey;
  const detail = useQuery({
    queryKey: ["inventory-detail", detailScope, view.tree, exactDetails],
    queryFn: ({ signal }) => {
      if (selectedId === null) return null;
      if (exactDetails && session.client !== null) return session.client.detail(selectedId, signal);
      const early = preview.client?.detail(selectedId);
      if (early !== null && early !== undefined) return early;
      return session.client?.detail(selectedId, signal) ?? null;
    },
    // Geometry completion triggers exact revalidation. Keep only the same release's
    // selected sheet mounted while it runs, without caching a preview as an exact result.
    placeholderData: (record, previous) =>
      exactDetails &&
      previous?.queryKey[1] === detailScope &&
      previous.queryKey[2] === view.tree &&
      previous.queryKey[3] === false &&
      record != null
        ? record
        : undefined,
    enabled:
      selectedId !== null &&
      (session.client !== null || preview.client?.detail(selectedId) != null),
  });

  const handleRetrySession = useEffectEvent((): AtlasHandlerOutcome => {
    session.retry();
    return { ok: true, waitForRender: true };
  });

  const handleRetryDetail = useEffectEvent(async (): Promise<AtlasHandlerOutcome> => {
    if (selectedId === null) {
      return {
        ok: false,
        code: "unavailable",
        message: "No tree is selected to retry.",
      };
    }
    const result = await detail.refetch();
    if (result.isError) {
      return {
        ok: false,
        code: "execution_failed",
        message: result.error.message || "Details could not load.",
      };
    }
    return { ok: true, waitForRender: true };
  });

  useEffect(
    () =>
      controller.registerHandlers({
        "session.retry": () => handleRetrySession(),
        "detail.retry": () => handleRetryDetail(),
      }),
    [controller],
  );

  function onViewport(bounds: Bounds | null, nextZoom: number) {
    setCamera({ key: releaseKey, bounds, zoom: nextZoom });
  }

  return {
    session,
    preview,
    previewQuery,
    findings,
    activeGroup,
    offset,
    openGroup,
    selectedId,
    detail,
    onViewport,
  };
}
