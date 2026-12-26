import { useQuery } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useState } from "react";
import type { Bounds, Dataset } from "./domain.ts";
import { useAtlasController } from "./interaction-api.ts";
import type { AtlasHandlerOutcome } from "./interaction-api.ts";
import { createInventorySession } from "./inventory-client.ts";
import type { InventoryClient } from "./inventory-client.ts";
import type { ViewState } from "./navigation.ts";
import { progressiveMapKey, useProgressiveMap } from "./use-progressive-map.ts";
import { useResults } from "./use-results.ts";

function datasetKey(dataset: Dataset): string {
  return `${dataset.id}:${dataset.release}:${dataset.sha256}`;
}

type SessionState = { key: string; client: InventoryClient | null; error: string | null };
function useInventorySession(dataBase: string, dataset: Dataset) {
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
  }, [dataBase, dataset, key]);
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

/** Keep the preview independent of search and retire it only after the first exact result. */
export function useInventory(dataBase: string, dataset: Dataset, view: ViewState) {
  const controller = useAtlasController();
  const releaseKey = datasetKey(dataset);
  const [handoff, setHandoff] = useState<string | null>(null);
  const preview = useProgressiveMap(dataBase, dataset, handoff !== progressiveMapKey(dataset));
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
  // Search starts at once; it never waits for the optional early map (issue #5).
  const session = useInventorySession(dataBase, dataset);
  const { findings, activeGroup, offset, openGroup } = useResults(
    releaseKey,
    session,
    view,
    viewport,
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
  const detail = useQuery({
    queryKey: ["inventory-detail", releaseKey, view.tree, exactDetails],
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
