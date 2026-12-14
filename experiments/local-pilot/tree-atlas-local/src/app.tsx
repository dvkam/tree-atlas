import { InventorySearch } from "./inventory-search.tsx";
import { activation, pressFromPointer, revealFromTrigger } from "./trigger-motion.ts";
import type { Activation } from "./trigger-motion.ts";
import { LocationPicker } from "./location-picker.tsx";
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { loadManifest, normalizeText } from "./catalog.ts";
import { measurementLabel, treeKey } from "./domain.ts";
import { inventoryAt } from "./local-inventory.ts";
import type { Bounds, Dataset, Manifest, Position, Tree } from "./domain.ts";
import type { InventoryClient } from "./inventory-client.ts";
import type { InventoryQuery, Summary } from "./index-format.ts";
import { createInitialSnapshot, useAtlasController } from "./interaction-api.ts";
import type { AtlasMode, DatasetSnapshot } from "./interaction-api.ts";
import { createRemoteInventorySession } from "./remote-inventory.ts";
import { createOfflineInventorySession } from "./offline-client.ts";
import { offlineStore } from "./offline-store.ts";
import type { OfflinePackStatus, OfflineProgress } from "./offline-store.ts";
import { useView } from "./navigation.ts";
import type { ViewState } from "./navigation.ts";

const TreeMap = lazy(async () => ({ default: (await import("./map.tsx")).TreeMap }));
const dataBase = new URL("data/", document.baseURI).href;
const number = new Intl.NumberFormat("en");
const PAGE_SIZE = 30;
const configSchema = z.object({
  contractVersion: z.literal("1.0.0"),
  fingerprints: z.record(z.string(), z.string().regex(/^[a-f0-9]{64}$/u)),
});
type LocalConfig = z.infer<typeof configSchema>;
type RetryActionType = "catalogue.retry" | "session.retry" | "results.retry" | "detail.retry";

function summaryKey(tree: Summary): string {
  return `${tree.dataset}:${tree.sourceId}`;
}
function datasetKey(dataset: Dataset): string {
  return `${dataset.id}:${dataset.release}:${dataset.sha256}`;
}
function message(error: unknown): string {
  return error instanceof Error ? error.message : "The operation could not complete.";
}
function toDatasetSnapshot(dataset: Dataset): DatasetSnapshot {
  return {
    id: dataset.id,
    city: dataset.city,
    country: dataset.country,
    release: dataset.release,
    count: dataset.count,
    bounds: dataset.bounds,
    viewBounds: dataset.viewBounds ?? null,
  };
}
function Notice({
  title,
  text,
  retryAction,
}: {
  title: string;
  text: string;
  retryAction?: RetryActionType | undefined;
}) {
  const controller = useAtlasController();
  return (
    <div className="notice" aria-live="polite">
      <h2>{title}</h2>
      <p>{text}</p>
      {retryAction !== undefined && (
        <button
          onClick={() => {
            void controller.dispatch({ type: retryAction }, { source: "human" });
          }}
        >
          Try again
        </button>
      )}
    </div>
  );
}
function useShell() {
  const [status, setStatus] = useState(() =>
    import.meta.env.PROD && "serviceWorker" in navigator
      ? "Preparing the offline app shell…"
      : "Offline refresh requires the local production preview.",
  );
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true;
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) {
      return undefined;
    }
    const timeout = window.setTimeout(() => {
      if (active) setStatus("The offline app shell is not ready. Reload to retry.");
    }, 15000);
    void navigator.serviceWorker
      .register("/sw.js")
      .then(() => navigator.serviceWorker.ready)
      .then(() => {
        if (active) {
          window.clearTimeout(timeout);
          setReady(true);
          setStatus("App shell ready for offline refresh.");
        }
      })
      .catch((error: unknown) => {
        if (active) {
          window.clearTimeout(timeout);
          setStatus(message(error));
        }
      });
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, []);
  return { ready, status };
}
export function App() {
  const controller = useAtlasController();
  const [, navigate] = useView();
  const catalogue = useQuery({
    queryKey: ["local-catalogue", dataBase],
    queryFn: async ({ signal }) => {
      const [manifest, response] = await Promise.all([
        loadManifest(dataBase, signal),
        fetch(new URL("local-config.json", dataBase), { signal }),
      ]);
      if (!response.ok) throw new Error("The local API configuration could not load.");
      return { manifest, config: configSchema.parse(await response.json()) };
    },
  });
  const shell = useShell();
  const [resetToken, setResetToken] = useState(0);
  const handleResetHome = useEffectEvent(async () => {
    setResetToken((value) => value + 1);
    await navigate({
      city: "vienna",
      q: "",
      area: null,
      tree: null,
      release: null,
      canopy: false,
    });
  });
  const handleRetryCatalogue = useEffectEvent(async () => {
    const result = await catalogue.refetch();
    if (result.isError) {
      return {
        ok: false as const,
        code: "execution_failed" as const,
        message: message(result.error),
      };
    }
    return { ok: true as const };
  });

  useEffect(() => {
    return controller.registerHandlers({
      "app.resetHome": () => handleResetHome(),
      "catalogue.retry": () => handleRetryCatalogue(),
    });
  }, [controller]);

  useEffect(() => {
    controller.updateState((prev) => ({
      ...prev,
      shell,
      datasets:
        catalogue.data !== undefined ? catalogue.data.manifest.datasets.map(toDatasetSnapshot) : [],
      phase: catalogue.isPending ? "loading" : catalogue.isError ? "error" : prev.phase,
    }));
  }, [controller, shell, catalogue.data, catalogue.isPending, catalogue.isError]);

  return (
    <>
      <header className="masthead">
        <a
          className="brand"
          href="/"
          onClick={(event) => {
            event.preventDefault();
            void controller.dispatch({ type: "app.resetHome" }, { source: "human" });
          }}
        >
          Tree Atlas
        </a>
        <span className="pilot-badge">LOCAL CARBON PILOT</span>
      </header>
      {catalogue.isPending && (
        <Notice title="Opening the atlas" text="Loading the pinned local catalogue…" />
      )}
      {catalogue.isError && (
        <Notice
          title="The catalogue could not load"
          text={catalogue.error.message}
          retryAction="catalogue.retry"
        />
      )}
      {catalogue.data !== undefined && (
        <Explorer key={resetToken} {...catalogue.data} shell={shell} />
      )}
    </>
  );
}
function Explorer({
  manifest,
  config,
  shell,
}: {
  manifest: Manifest;
  config: LocalConfig;
  shell: { ready: boolean; status: string };
}) {
  const controller = useAtlasController();
  const [view, navigate] = useView();
  const dataset = manifest.datasets.find((item) => item.id === view.city);
  const fingerprint = dataset !== undefined ? config.fingerprints[dataset.id] : undefined;
  const releaseMismatch =
    dataset !== undefined && view.release !== null && view.release !== dataset.release;
  const phase =
    dataset === undefined
      ? "unavailable_city"
      : releaseMismatch
        ? "unavailable_release"
        : fingerprint === undefined
          ? "missing_fingerprint"
          : "ready";

  const handleOpenFrozenRelease = useEffectEvent(async () => {
    if (dataset === undefined || !releaseMismatch) {
      return {
        ok: false as const,
        code: "action_unavailable" as const,
        message: "No mismatched release is active.",
      };
    }
    await navigate({ ...view, release: dataset.release, tree: null });
    return { ok: true as const };
  });

  useEffect(() => {
    controller.updateState((prev) => {
      if (phase !== "ready") {
        const empty = createInitialSnapshot();
        return {
          ...empty,
          datasets: prev.datasets,
          shell: prev.shell,
          availableActions: prev.availableActions,
          phase,
          view,
        };
      }
      return {
        ...prev,
        phase,
        view,
      };
    });
  }, [controller, phase, view]);

  useEffect(() => {
    if (!releaseMismatch || dataset === undefined) return undefined;
    return controller.registerHandlers({
      "release.openFrozen": () => handleOpenFrozenRelease(),
    });
  }, [controller, releaseMismatch, dataset]);

  if (dataset === undefined)
    return (
      <Notice
        title="This inventory is unavailable"
        text="Choose one of the four local pilot cities."
      />
    );
  if (releaseMismatch)
    return (
      <div>
        <Notice
          title="This saved release is unavailable"
          text="This local pilot serves only its frozen release. No newer records were substituted."
        />
        <button
          onClick={() => {
            void controller.dispatch({ type: "release.openFrozen" }, { source: "human" });
          }}
        >
          Open the frozen pilot release
        </button>
      </div>
    );
  if (fingerprint === undefined)
    return (
      <Notice
        title="This inventory is unavailable"
        text="Its frozen content fingerprint is missing."
      />
    );
  return (
    <CityExplorer
      key={datasetKey(dataset)}
      manifest={manifest}
      dataset={dataset}
      fingerprint={fingerprint}
      view={view}
      navigate={navigate}
      shell={shell}
    />
  );
}
type SessionState = { key: string; client: InventoryClient | null; error: string | null };
function useInventory(dataset: Dataset, mode: AtlasMode, fingerprint: string) {
  const [attempt, setAttempt] = useState(0);
  const key = `${datasetKey(dataset)}:${mode}:${attempt}`;
  const [state, setState] = useState<SessionState | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    let client: InventoryClient | null = null;
    const work =
      mode === "offline"
        ? createOfflineInventorySession(dataBase, dataset, controller.signal)
        : createRemoteInventorySession(
            {
              base: new URL("/api/", location.origin).href,
              dataset,
              releaseFingerprint: fingerprint,
              normalizeText,
            },
            controller.signal,
          );
    void work
      .then((created) => {
        if (!active) {
          created.dispose();
          return;
        }
        client = created;
        setState({ key, client: created, error: null });
      })
      .catch((error: unknown) => {
        if (active) setState({ key, client: null, error: message(error) });
      });
    return () => {
      active = false;
      controller.abort();
      client?.dispose();
    };
  }, [dataset, key, mode, fingerprint]);
  return {
    key,
    client: state?.key === key ? state.client : null,
    error: state?.key === key ? state.error : null,
    retry: () => setAttempt((value) => value + 1),
  };
}
type ClusterSelection = { id: string | number; request: InventoryQuery; offset: number };
function CityExplorer({
  manifest,
  dataset,
  fingerprint,
  view,
  navigate,
  shell,
}: {
  manifest: Manifest;
  dataset: Dataset;
  fingerprint: string;
  view: ViewState;
  navigate: (view: ViewState) => Promise<void>;
  shell: { ready: boolean; status: string };
}) {
  const controller = useAtlasController();
  const [mode, setMode] = useState<AtlasMode>(() => {
    try {
      return localStorage.getItem("tree-atlas-local-mode") === "offline" ? "offline" : "api";
    } catch {
      return "api";
    }
  });
  const session = useInventory(dataset, mode, fingerprint);
  const [paging, setPaging] = useState({ key: "", offset: 0 });
  const scopeKey = `${session.key}:${view.q}:${view.area?.join(",") ?? ""}`;
  const offset = paging.key === scopeKey ? paging.offset : 0;
  const [camera, setCamera] = useState<{ bounds: Bounds; zoom: number } | null>(null);
  const viewport = camera?.bounds ?? dataset.viewBounds ?? dataset.bounds;
  const zoom = camera?.zoom ?? 11;
  const request: InventoryQuery = {
    q: view.q,
    area: view.area,
    viewport,
    zoom,
    offset,
    limit: PAGE_SIZE,
  };
  const findings = useQuery({
    queryKey: ["local-query", session.key, view.q, view.area, viewport, zoom, offset],
    queryFn: async () => {
      if (session.client === null) throw new Error("The inventory is not ready.");
      return { ...(await session.client.query(request)), offset };
    },
    enabled: session.client !== null && camera !== null,
    gcTime: 0,
  });
  const selectedId =
    view.tree?.startsWith(`${dataset.id}:`) === true
      ? view.tree.slice(dataset.id.length + 1)
      : null;
  const detail = useQuery({
    queryKey: ["local-detail", session.key, selectedId],
    queryFn: () => {
      if (session.client === null || selectedId === null)
        throw new Error("The inventory is not ready.");
      return session.client.detail(selectedId);
    },
    enabled: session.client !== null && selectedId !== null,
    gcTime: 0,
  });
  const [cluster, setCluster] = useState<ClusterSelection | null>(null);
  const clusterHeading = useRef<HTMLHeadingElement>(null);
  const clusterTrigger = useRef<HTMLElement | null>(null);
  const clusterOrigin = useRef<Activation | null>(null);
  const clusterId = cluster?.id;
  useEffect(() => {
    const heading = clusterHeading.current;
    if (clusterId === undefined || !heading) return;
    heading.focus();
    const panel = heading.parentElement;
    if (panel && clusterOrigin.current) revealFromTrigger(panel, clusterOrigin.current);
  }, [clusterId]);
  const clusterKey = JSON.stringify([scopeKey, viewport, zoom]);
  const [clusterScope, setClusterScope] = useState(clusterKey);
  if (clusterScope !== clusterKey) {
    setClusterScope(clusterKey);
    if (cluster !== null) setCluster(null);
  }
  const members = useQuery({
    queryKey: ["local-cluster", session.key, cluster],
    queryFn: async () => {
      if (
        session.client === null ||
        cluster === null ||
        !("clusterMembers" in session.client) ||
        typeof session.client.clusterMembers !== "function"
      )
        throw new Error("Cluster members are unavailable.");
      return session.client.clusterMembers(
        { ...cluster.request, offset: cluster.offset, limit: PAGE_SIZE },
        cluster.id,
      );
    },
    enabled: session.client !== null && cluster !== null,
    gcTime: 0,
  });
  const [packRevision, setPackRevision] = useState(0);
  const pack = useQuery({
    queryKey: ["offline-pack", datasetKey(dataset), packRevision],
    queryFn: () => offlineStore.getStatus(dataset),
    gcTime: 0,
  });
  const [progress, setProgress] = useState<OfflineProgress | null>(null);
  const [packError, setPackError] = useState<string | null>(null);
  const downloading = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      downloading.current?.abort();
    },
    [],
  );
  const [saved, setSaved] = useState<{ key: string; text: string } | null>(null);
  const [locationMessage, setLocationMessage] = useState("");
  function update(changes: Partial<ViewState>) {
    void navigate({ ...view, release: dataset.release, ...changes });
  }
  const opener = useRef<{ id: string; source: Activation } | null>(null);
  const detailReturnTo = useRef<HTMLElement | null>(null);
  const takeOpener = useCallback((id: string): Activation | null => {
    const selected = opener.current;
    opener.current = null;
    if (selected?.id === id) {
      detailReturnTo.current = selected.source.element;
      return selected.source;
    }
    detailReturnTo.current = null;
    return null;
  }, []);
  function changeCity(next: Dataset) {
    return navigate({
      city: next.id,
      release: next.release,
      q: "",
      area: null,
      tree: null,
      canopy: false,
    });
  }
  function changeMode(next: AtlasMode) {
    try {
      localStorage.setItem("tree-atlas-local-mode", next);
    } catch {
      /* This session still works without persistence. */
    }
    setMode(next);
    setCluster(null);
  }
  async function install() {
    const abortController = new AbortController();
    downloading.current = abortController;
    setPackError(null);
    setProgress({ stage: "downloading", bytes: 0, total: offlineStore.plan(dataset).bytes });
    try {
      await offlineStore.install(dataset, abortController.signal, setProgress, dataBase);
      setPackRevision((value) => value + 1);
      return { ok: true as const };
    } catch (error) {
      const errorMessage = abortController.signal.aborted
        ? "City download was canceled."
        : message(error);
      if (!abortController.signal.aborted) setPackError(errorMessage);
      return {
        ok: false as const,
        code: "execution_failed" as const,
        message: errorMessage,
      };
    } finally {
      if (downloading.current === abortController) {
        downloading.current = null;
        setProgress(null);
      }
    }
  }
  async function saveDetails(tree: Tree) {
    const key = treeKey(tree);
    try {
      await offlineStore.saveDetail(dataset, tree);
      setSaved({ key, text: "Details saved for offline use." });
      return { ok: true as const };
    } catch (error) {
      const errorMessage = message(error);
      setSaved({ key, text: errorMessage });
      return {
        ok: false as const,
        code: "execution_failed" as const,
        message: errorMessage,
      };
    }
  }
  function applyPosition(position: Position): boolean {
    const place = inventoryAt(manifest.datasets, position);
    if (place === undefined) {
      setLocationMessage("Your location is outside the pilot inventory extents.");
      return false;
    }
    const [lon, lat] = position;
    const span = 0.0045;
    const width = span / Math.cos((lat * Math.PI) / 180);
    void navigate({
      city: place.id,
      release: place.release,
      q: "",
      area: [lon - width, lat - span, lon + width, lat + span],
      tree: null,
      canopy: false,
    });
    setLocationMessage("Showing published records around your location.");
    return true;
  }
  function locate(explicitPosition?: Position) {
    if (explicitPosition !== undefined) {
      if (!applyPosition(explicitPosition)) {
        return {
          ok: false as const,
          code: "not_found" as const,
          message: "Your location is outside the pilot inventory extents.",
        };
      }
      return { ok: true as const };
    }
    if (!("geolocation" in navigator)) {
      setLocationMessage("Location access is unavailable.");
      return {
        ok: false as const,
        code: "action_unavailable" as const,
        message: "Location access is unavailable.",
      };
    }
    setLocationMessage("Finding your location…");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        applyPosition([coords.longitude, coords.latitude]);
      },
      () => setLocationMessage("Location was unavailable."),
      { timeout: 10000, maximumAge: 60000 },
    );
    return { ok: true as const };
  }
  const packStatus: OfflinePackStatus | undefined = pack.data;
  const planBytes = offlineStore.plan(dataset).bytes;

  const handleCitySelect = useEffectEvent(
    async (
      action: Extract<import("./interaction-api.ts").AtlasAction, { type: "city.select" }>,
    ) => {
      const target = manifest.datasets.find((item) => item.id === action.city);
      if (target === undefined) {
        return {
          ok: false as const,
          code: "not_found" as const,
          message: `City "${action.city}" is not in the loaded catalogue.`,
        };
      }
      await changeCity(target);
      return { ok: true as const };
    },
  );
  const handleModeSet = useEffectEvent(
    (action: Extract<import("./interaction-api.ts").AtlasAction, { type: "mode.set" }>) => {
      if (action.mode === mode) {
        return {
          ok: false as const,
          code: "action_disabled" as const,
          message: `Already using ${action.mode} mode.`,
        };
      }
      if (action.mode === "offline" && packStatus?.state !== "ready") {
        return {
          ok: false as const,
          code: "action_disabled" as const,
          message: "Downloaded city pack is not ready.",
        };
      }
      changeMode(action.mode);
      return { ok: true as const };
    },
  );
  const handleDownloadCity = useEffectEvent(() => {
    if (!shell.ready || progress !== null) {
      return {
        ok: false as const,
        code: "action_disabled" as const,
        message:
          progress !== null
            ? "A city download is already in progress."
            : "Offline app shell is not ready.",
      };
    }
    return install();
  });
  const handleCancelDownload = useEffectEvent(() => {
    if (downloading.current === null) {
      return {
        ok: false as const,
        code: "action_disabled" as const,
        message: "No offline download is currently in progress.",
      };
    }
    downloading.current.abort();
    return { ok: true as const };
  });
  const handleNearMe = useEffectEvent((position?: Position) => locate(position));
  const handleCanopySet = useEffectEvent((enabled: boolean) => {
    if (mode === "offline") {
      return {
        ok: false as const,
        code: "action_disabled" as const,
        message: "Canopy layer is only available in online API mode.",
      };
    }
    update({ canopy: enabled });
    return { ok: true as const };
  });
  const handleSessionRetry = useEffectEvent(() => {
    session.retry();
  });
  const handleResultsRetry = useEffectEvent(async () => {
    const result = await findings.refetch();
    if (result.isError) {
      return {
        ok: false as const,
        code: "execution_failed" as const,
        message: message(result.error),
      };
    }
    return { ok: true as const };
  });
  const handleResultsSetPage = useEffectEvent((nextOffset: number) => {
    const total = findings.data?.total;
    if (total !== undefined && nextOffset >= total && total > 0) {
      return {
        ok: false as const,
        code: "action_disabled" as const,
        message: `Offset ${nextOffset} is past the end of ${total} results.`,
      };
    }
    setPaging({ key: scopeKey, offset: nextOffset });
    return { ok: true as const };
  });
  const handleResultsNextPage = useEffectEvent(() => {
    const data = findings.data;
    if (data === undefined || data.offset + data.items.length >= data.total) {
      return {
        ok: false as const,
        code: "action_disabled" as const,
        message: "Already on the last page of results.",
      };
    }
    setPaging({ key: scopeKey, offset: data.offset + PAGE_SIZE });
    return { ok: true as const };
  });
  const handleResultsPreviousPage = useEffectEvent(() => {
    if (offset === 0) {
      return {
        ok: false as const,
        code: "action_disabled" as const,
        message: "Already on the first page of results.",
      };
    }
    setPaging({ key: scopeKey, offset: Math.max(0, offset - PAGE_SIZE) });
    return { ok: true as const };
  });
  const handleFiltersClear = useEffectEvent(() => {
    if (view.q === "" && view.area === null) {
      return {
        ok: false as const,
        code: "action_disabled" as const,
        message: "No active filters to clear.",
      };
    }
    update({ q: "", area: null, tree: null });
    return { ok: true as const };
  });
  const handleTreeSelect = useEffectEvent(
    async (selectedKey: string, meta: import("./interaction-api.ts").DispatchMeta) => {
      const colonIndex = selectedKey.indexOf(":");
      const targetPrefix = colonIndex >= 0 ? selectedKey.slice(0, colonIndex) : dataset.id;
      const normalizedKey = colonIndex >= 0 ? selectedKey : `${dataset.id}:${selectedKey}`;
      if (targetPrefix !== dataset.id) {
        const targetCity = manifest.datasets.find((item) => item.id === targetPrefix);
        if (targetCity === undefined) {
          return {
            ok: false as const,
            code: "not_found" as const,
            message: `Tree "${selectedKey}" belongs to unknown city "${targetPrefix}".`,
          };
        }
        await navigate({
          city: targetCity.id,
          release: targetCity.release,
          q: "",
          area: null,
          tree: normalizedKey,
          canopy: false,
        });
        return { ok: true as const };
      }
      if (meta.activation !== undefined) {
        opener.current = { id: normalizedKey, source: meta.activation };
      }
      update({ tree: normalizedKey });
      return { ok: true as const };
    },
  );
  const handleDetailClose = useEffectEvent((meta: import("./interaction-api.ts").DispatchMeta) => {
    if (view.tree === null) {
      return {
        ok: false as const,
        code: "action_disabled" as const,
        message: "No tree detail panel is open.",
      };
    }
    if (meta.source === "human" && detail.data != null) {
      const selection = treeKey(detail.data);
      const trigger = detailReturnTo.current?.isConnected
        ? detailReturnTo.current
        : document.getElementById(`record-${selection}`);
      (trigger ?? document.getElementById("tree-search"))?.focus();
    }
    update({ tree: null });
    return { ok: true as const };
  });
  const handleDetailRetry = useEffectEvent(async () => {
    if (selectedId === null) {
      return {
        ok: false as const,
        code: "action_disabled" as const,
        message: "No tree is currently selected.",
      };
    }
    const result = await detail.refetch();
    if (result.isError) {
      return {
        ok: false as const,
        code: "execution_failed" as const,
        message: message(result.error),
      };
    }
    return { ok: true as const };
  });
  const handleDetailSaveOffline = useEffectEvent(() => {
    if (detail.data == null) {
      return {
        ok: false as const,
        code: "action_disabled" as const,
        message: "No loaded tree details to save offline.",
      };
    }
    return saveDetails(detail.data);
  });
  const handleClusterOpen = useEffectEvent(
    (clusterIdArg: string | number, meta: import("./interaction-api.ts").DispatchMeta) => {
      const markers = findings.data?.markers ?? [];
      const match = markers.find(
        (item) => item.kind === "cluster" && String(item.id) === String(clusterIdArg),
      );
      if (match === undefined || match.kind !== "cluster") {
        return {
          ok: false as const,
          code: "not_found" as const,
          message: `Cluster "${String(clusterIdArg)}" is not in the current map view.`,
        };
      }
      clusterTrigger.current = meta.trigger ?? null;
      clusterOrigin.current = meta.trigger ? activation(meta.trigger) : null;
      setCluster({ id: match.id, request, offset: 0 });
      return { ok: true as const };
    },
  );
  const handleClusterClose = useEffectEvent((meta: import("./interaction-api.ts").DispatchMeta) => {
    if (cluster === null) {
      return {
        ok: false as const,
        code: "action_disabled" as const,
        message: "No cluster records panel is open.",
      };
    }
    setCluster(null);
    if (meta.source === "human") {
      clusterTrigger.current?.focus();
    }
    return { ok: true as const };
  });
  const handleClusterSetPage = useEffectEvent((nextOffset: number) => {
    if (cluster === null) {
      return {
        ok: false as const,
        code: "action_disabled" as const,
        message: "No cluster records panel is open.",
      };
    }
    const total = members.data?.total;
    if (total !== undefined && nextOffset >= total && total > 0) {
      return {
        ok: false as const,
        code: "action_disabled" as const,
        message: `Offset ${nextOffset} is past the end of ${total} cluster records.`,
      };
    }
    setCluster({ ...cluster, offset: nextOffset });
    return { ok: true as const };
  });
  const handleClusterNextPage = useEffectEvent(() => {
    const data = members.data;
    if (
      cluster === null ||
      data === undefined ||
      cluster.offset + data.items.length >= data.total
    ) {
      return {
        ok: false as const,
        code: "action_disabled" as const,
        message: "Already on the last page of cluster records.",
      };
    }
    setCluster({ ...cluster, offset: cluster.offset + PAGE_SIZE });
    return { ok: true as const };
  });
  const handleClusterPreviousPage = useEffectEvent(() => {
    if (cluster === null || cluster.offset === 0) {
      return {
        ok: false as const,
        code: "action_disabled" as const,
        message: "Already on the first page of cluster records.",
      };
    }
    setCluster({
      ...cluster,
      offset: Math.max(0, cluster.offset - PAGE_SIZE),
    });
    return { ok: true as const };
  });
  const handleMapSetArea = useEffectEvent((nextArea: Bounds | null) => {
    update({ area: nextArea, tree: null });
  });

  useEffect(() => {
    return controller.registerHandlers({
      "city.select": (action) => handleCitySelect(action),
      "mode.set": (action) => handleModeSet(action),
      "offline.downloadCity": () => handleDownloadCity(),
      "offline.cancelDownload": () => handleCancelDownload(),
      "location.nearMe": (action) => handleNearMe(action.position),
      "canopy.set": (action) => handleCanopySet(action.enabled),
      "session.retry": () => handleSessionRetry(),
      "results.retry": () => handleResultsRetry(),
      "results.setPage": (action) => handleResultsSetPage(action.offset),
      "results.nextPage": () => handleResultsNextPage(),
      "results.previousPage": () => handleResultsPreviousPage(),
      "filters.clear": () => handleFiltersClear(),
      "tree.select": (action, meta) => handleTreeSelect(action.treeKey, meta),
      "detail.close": (_action, meta) => handleDetailClose(meta),
      "detail.retry": () => handleDetailRetry(),
      "detail.saveOffline": () => handleDetailSaveOffline(),
      "cluster.open": (action, meta) => handleClusterOpen(action.clusterId, meta),
      "cluster.close": (_action, meta) => handleClusterClose(meta),
      "cluster.setPage": (action) => handleClusterSetPage(action.offset),
      "cluster.nextPage": () => handleClusterNextPage(),
      "cluster.previousPage": () => handleClusterPreviousPage(),
      "map.setArea": (action) => handleMapSetArea(action.area),
    });
  }, [controller]);

  useEffect(() => {
    const resultsStatus = findings.isError
      ? "error"
      : findings.data !== undefined
        ? "ready"
        : findings.isFetching || findings.isPending
          ? "loading"
          : "idle";
    const detailStatus =
      selectedId === null
        ? "idle"
        : detail.isError
          ? "error"
          : detail.isSuccess
            ? detail.data === null
              ? "not_found"
              : "ready"
            : "loading";
    const clusterSnapshot =
      cluster === null
        ? null
        : {
            id: cluster.id,
            offset: cluster.offset,
            status: members.isError
              ? ("error" as const)
              : members.data !== undefined
                ? ("ready" as const)
                : ("loading" as const),
            total: members.data?.total ?? null,
            items: members.data?.items ?? [],
            error: members.isError ? members.error.message : null,
          };
    controller.updateState((prev) => ({
      ...prev,
      mode,
      offline: {
        packStatus: packStatus ?? null,
        progress,
        error: packError,
        planBytes,
      },
      location: { message: locationMessage },
      session: { ready: session.client !== null, error: session.error },
      results: {
        status: resultsStatus,
        offset: findings.data?.offset ?? offset,
        limit: PAGE_SIZE,
        total: findings.data?.total ?? null,
        locatedTotal: findings.data?.locatedTotal ?? null,
        viewportLocatedTotal: findings.data?.viewportLocatedTotal ?? null,
        items: findings.data?.items ?? [],
        markersCount: findings.data?.markers.length ?? 0,
        mapAggregated: findings.data?.mapAggregated ?? false,
        error: findings.isError ? findings.error.message : null,
      },
      detail: {
        selectedId,
        status: detailStatus,
        tree: detail.data ?? null,
        savedMessage:
          detail.data != null && saved?.key === treeKey(detail.data) ? saved.text : null,
        error: detail.isError ? detail.error.message : null,
      },
      cluster: clusterSnapshot,
      map: {
        ...prev.map,
        viewport,
        zoom,
      },
    }));
  }, [
    controller,
    mode,
    packStatus,
    progress,
    packError,
    planBytes,
    locationMessage,
    session.client,
    session.error,
    findings.isError,
    findings.error,
    findings.data,
    findings.isFetching,
    findings.isPending,
    offset,
    selectedId,
    detail.isError,
    detail.error,
    detail.isSuccess,
    detail.data,
    saved,
    cluster,
    members.isError,
    members.error,
    members.data,
    viewport,
    zoom,
  ]);

  return (
    <main className="atlas" onPointerDownCapture={pressFromPointer}>
      <aside className="sidebar" aria-label="Search and tree records">
        <div className="intro">
          <p className="eyebrow">LOCAL RESEARCH PILOT</p>
          <h1>
            Every city has
            <br />
            <em>its own canopy.</em>
          </h1>
          <p className="lede">
            Search complete, pinned inventories through the local Carbon service, or download a city
            for offline use.
          </p>
        </div>
        <LocationPicker datasets={manifest.datasets} selected={dataset.id} />
        <section className="coverage-note" aria-label="Inventory connection">
          <h2>{mode === "api" ? "Local API" : "Downloaded city"}</h2>
          <p>No automatic switch between online data and saved data.</p>
          <button
            disabled={mode === "api"}
            onClick={() => {
              void controller.dispatch({ type: "mode.set", mode: "api" }, { source: "human" });
            }}
          >
            Use local API
          </button>{" "}
          <button
            disabled={mode === "offline" || packStatus?.state !== "ready"}
            onClick={() => {
              void controller.dispatch({ type: "mode.set", mode: "offline" }, { source: "human" });
            }}
          >
            Use downloaded city
          </button>
          <p className="small">{shell.status}</p>
          {packStatus?.state === "ready" && shell.ready ? (
            <output>
              Offline pack ready · {number.format(packStatus.bytes)} bytes · complete search and map
              positions. Save individual details separately. Street-map and canopy tiles need a
              connection.
            </output>
          ) : (
            <p className="small">
              {packStatus?.state === "ready"
                ? "City pack verified. Waiting for the offline app shell."
                : (packStatus?.message ?? "Checking downloaded city…")}
            </p>
          )}
          <p className="small">
            Complete city download: {number.format(planBytes)} bytes. Details are saved separately.
          </p>
          <button
            disabled={!shell.ready || progress !== null}
            onClick={() => {
              void controller.dispatch({ type: "offline.downloadCity" }, { source: "human" });
            }}
          >
            Download city for offline use
          </button>
          {progress !== null && (
            <>
              <output>
                {progress.stage}: {number.format(progress.bytes)} / {number.format(progress.total)}{" "}
                bytes
              </output>
              <button
                onClick={() => {
                  void controller.dispatch({ type: "offline.cancelDownload" }, { source: "human" });
                }}
              >
                Cancel download
              </button>
            </>
          )}
          {packError !== null && <p role="alert">{packError}</p>}
        </section>
        <div className="search-section">
          <InventorySearch
            key={session.key}
            query={view.q}
            client={session.client}
            datasets={manifest.datasets}
            onSearch={(q) => update({ q, tree: null })}
            onCity={(city) => {
              void changeCity(city);
            }}
          />
          <button
            className="location-button"
            onClick={() => {
              void controller.dispatch({ type: "location.nearMe" }, { source: "human" });
            }}
          >
            ⌖ Near me
          </button>
          {locationMessage !== "" && <output>{locationMessage}</output>}
        </div>
        <div className="coverage-note">
          <span className="eyebrow">{dataset.city} · FROZEN INVENTORY</span>
          <p>{dataset.coverage}</p>
          <p className="small">
            All {number.format(dataset.count)} records remain searchable. Records without
            coordinates appear in the list only. Published extent does not imply complete tree
            coverage.
          </p>
        </div>
        <div className="layer-control">
          <label>
            <input
              type="checkbox"
              checked={view.canopy}
              disabled={mode === "offline"}
              onChange={(event) => {
                void controller.dispatch(
                  { type: "canopy.set", enabled: event.target.checked },
                  { source: "human" },
                );
              }}
            />
            <span>
              Show canopy <small>Copernicus · reference year 2021 · online only</small>
            </span>
          </label>
        </div>
        {session.error !== null && (
          <Notice title="Records could not load" text={session.error} retryAction="session.retry" />
        )}
        {findings.isError && (
          <Notice
            title="The search could not complete"
            text={findings.error.message}
            retryAction="results.retry"
          />
        )}
        {selectedId !== null && detail.isPending && session.client !== null && (
          <p className="loading">Loading selected tree details…</p>
        )}
        {selectedId !== null && detail.isError && (
          <Notice
            title="Details could not load"
            text={detail.error.message}
            retryAction="detail.retry"
          />
        )}
        {selectedId !== null && detail.isSuccess && detail.data === null && (
          <Notice
            title="Record not found in this release"
            text="This identifier does not belong to the pinned inventory."
          />
        )}
        {selectedId !== null && detail.data != null && (
          <>
            <TreeDetails
              key={treeKey(detail.data)}
              tree={detail.data}
              dataset={dataset}
              takeOpener={takeOpener}
            />
            <button
              onClick={() => {
                void controller.dispatch({ type: "detail.saveOffline" }, { source: "human" });
              }}
            >
              Save details for offline use
            </button>
            {saved?.key === treeKey(detail.data) && <output>{saved.text}</output>}
          </>
        )}
        {cluster !== null && (
          <section aria-label="Cluster records" className="tree-detail">
            <button
              onClick={() => {
                void controller.dispatch({ type: "cluster.close" }, { source: "human" });
              }}
            >
              Close cluster records
            </button>
            <h2 ref={clusterHeading} tabIndex={-1}>
              {members.data === undefined
                ? "Loading cluster records…"
                : `${number.format(members.data.total)} records in this cluster`}
            </h2>
            {members.isError && (
              <Notice title="Cluster records could not load" text={members.error.message} />
            )}{" "}
            {members.data !== undefined && (
              <TreeList
                kind="cluster"
                label="Cluster members"
                trees={members.data.items}
                total={members.data.total}
                offset={cluster.offset}
                selected={view.tree}
              />
            )}
          </section>
        )}
        <div className="results-heading">
          <h2>
            {findings.data === undefined
              ? "Searching…"
              : `${number.format(findings.data.total)} records`}
          </h2>
          {(view.q !== "" || view.area !== null) && (
            <button
              className="text-button"
              onClick={() => {
                void controller.dispatch({ type: "filters.clear" }, { source: "human" });
              }}
            >
              Clear filters
            </button>
          )}
        </div>
        <p className="small result-scope">
          {view.area === null ? "Across this pinned inventory" : "Inside your selected map area"}
          {view.q !== "" ? ` · “${view.q}”` : ""}
        </p>
        {findings.data !== undefined && (
          <>
            <p className="small">
              {number.format(findings.data.locatedTotal ?? 0)} matching records with coordinates ·{" "}
              {number.format(findings.data.viewportLocatedTotal ?? 0)} in the current map view.
            </p>
            <TreeList
              kind="results"
              trees={findings.data.items}
              total={findings.data.total}
              offset={findings.data.offset}
              selected={view.tree}
            />
          </>
        )}
        <footer className="source-footer">
          <p>
            <a href={dataset.sourceUrl}>{dataset.attribution} ↗</a> ·{" "}
            <a href={dataset.licenseUrl}>{dataset.license}</a>
          </p>
          <p>
            Release <code>{dataset.release}</code>. Retrieved{" "}
            {new Date(dataset.fetchedAt).toLocaleDateString("en-GB")}. Missing measurements stay
            unknown.
          </p>
          <p>
            Online map tiles: OpenStreetMap. Online canopy layer: Copernicus. Inventory downloads
            and API calls stay on the local pilot server.
          </p>
        </footer>
      </aside>
      <Suspense fallback={<div className="map-panel loading">Opening the map…</div>}>
        <TreeMap
          dataset={dataset}
          markers={findings.data?.markers ?? []}
          aggregated={findings.data?.mapAggregated ?? false}
          preview={false}
          loading={session.error === null && !findings.isError && findings.data === undefined}
          updating={findings.isFetching}
          selectedTree={view.tree !== null ? (detail.data ?? null) : null}
          canopy={mode === "api" && view.canopy}
          area={view.area}
          onViewport={(bounds, nextZoom) => setCamera({ bounds, zoom: nextZoom })}
        />
      </Suspense>
    </main>
  );
}

function TreeList({
  kind,
  trees,
  label = "Tree records",
  total,
  offset,
  selected,
}: {
  kind: "results" | "cluster";
  trees: readonly Summary[];
  label?: string;
  total: number;
  offset: number;
  selected: string | null;
}) {
  const controller = useAtlasController();
  if (total === 0)
    return (
      <p className="empty">
        No matching source records. Try another term or clear the filters. This does not mean there
        are no trees here.
      </p>
    );
  const previousAction = kind === "results" ? "results.previousPage" : "cluster.previousPage";
  const nextAction = kind === "results" ? "results.nextPage" : "cluster.nextPage";
  return (
    <>
      <ul className="tree-list" aria-label={label}>
        {trees.map((tree) => (
          <li key={summaryKey(tree)}>
            <button
              id={`${label === "Tree records" ? "record" : "cluster-record"}-${summaryKey(tree)}`}
              aria-pressed={selected === summaryKey(tree)}
              onClick={(event) => {
                void controller.dispatch(
                  { type: "tree.select", treeKey: summaryKey(tree) },
                  {
                    source: "human",
                    activation: activation(event.currentTarget, event.nativeEvent),
                  },
                );
              }}
            >
              <span className="list-leaf" aria-hidden="true">
                ⌁
              </span>
              <span>
                <strong>{tree.commonName ?? tree.scientificName ?? "Unidentified tree"}</strong>
                <small>
                  {tree.scientificName !== tree.commonName ? tree.scientificName : tree.location}
                </small>
                <small>
                  {tree.location ?? `Source record ${tree.sourceId}`}
                  {tree.tag !== null ? ` · Tag ${tree.tag}` : ""}
                </small>
              </span>
              <span aria-hidden="true">↗</span>
            </button>
          </li>
        ))}
      </ul>
      <nav className="pagination" aria-label="Results pages">
        <button
          disabled={offset === 0}
          onClick={() => {
            void controller.dispatch({ type: previousAction }, { source: "human" });
          }}
        >
          Previous
        </button>
        <span>
          {number.format(offset + 1)}–{number.format(Math.min(offset + trees.length, total))} of{" "}
          {number.format(total)}
        </span>
        <button
          disabled={offset + trees.length >= total}
          onClick={() => {
            void controller.dispatch({ type: nextAction }, { source: "human" });
          }}
        >
          Next
        </button>
      </nav>
    </>
  );
}

function TreeDetails({
  takeOpener,
  tree,
  dataset,
}: {
  takeOpener: (id: string) => Activation | null;
  tree: Tree;
  dataset: Dataset;
}) {
  const controller = useAtlasController();
  const selection = treeKey(tree);
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    const heading = document.getElementById(`detail-${selection}`);
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: "nearest", behavior: "instant" });
    const source = takeOpener(selection);
    if (section.current && source) {
      revealFromTrigger(section.current, source);
    }
  }, [takeOpener, selection]);
  return (
    <section ref={section} className="tree-detail" aria-label="Selected tree details">
      <div className="detail-heading">
        <span className="eyebrow">INVENTORY RECORD</span>
        <button
          onClick={() => {
            void controller.dispatch({ type: "detail.close" }, { source: "human" });
          }}
          aria-label="Close tree details"
        >
          ×
        </button>
      </div>
      <h2 id={`detail-${selection}`} tabIndex={-1}>
        {tree.commonName ?? tree.scientificName ?? "Unidentified tree"}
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
      {tree.scientificName !== null && <p className="latin">{tree.scientificName}</p>}
      <dl>
        <div>
          <dt>Height</dt>
          <dd>{measurementLabel(tree.height)}</dd>
        </div>
        <div>
          <dt>Crown diameter</dt>
          <dd>{measurementLabel(tree.crown)}</dd>
        </div>
        <div>
          <dt>Trunk circumference</dt>
          <dd>{measurementLabel(tree.circumference)}</dd>
        </div>
        <div>
          <dt>Planted</dt>
          <dd>
            {tree.plantingYear ?? "Not recorded"}
            {tree.plantingEstimated ? " (estimated)" : ""}
          </dd>
        </div>
        <div>
          <dt>Age</dt>
          <dd>{tree.age ?? "Not recorded"}</dd>
        </div>
        <div>
          <dt>Observation</dt>
          <dd>{tree.observedAt ?? "Not recorded"}</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>{tree.status === "unknown" ? "Not recorded" : tree.status}</dd>
        </div>
        <div>
          <dt>Tag</dt>
          <dd>{tree.tag ?? "Not recorded"}</dd>
        </div>
      </dl>
      <p className="small">
        {tree.location ?? dataset.city} ·{" "}
        {tree.position === null
          ? "Location not recorded"
          : `${tree.position[1].toFixed(5)}, ${tree.position[0].toFixed(5)}`}
      </p>
      <p className="small">
        Source ID {tree.sourceId} ·{" "}
        {tree.idScope === "stable"
          ? "Provider-stable identifier"
          : "Identifier scoped to this release"}
        . This link retains the source release.
      </p>
    </section>
  );
}
