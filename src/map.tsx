import { activation } from "./trigger-motion.ts";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import L from "leaflet";
import type { Bounds, Dataset, Position } from "./domain.ts";
import { maxMapZoom } from "./index-format.ts";
import type { MapGroup, MapItem, Summary } from "./index-format.ts";
import { basemapUrl, canopyUrl, useAtlasController } from "./interaction-api.ts";
import { normalizeViewport } from "./viewport.ts";
import { hitRadius, mouseHitRadius, nearestDot } from "./map-hit.ts";

import "leaflet/dist/leaflet.css";

// "843", "4.1K", "46K", "1.1M": four characters at most, so the count fits its 44 px badge.
const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const compactWhole = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 0,
});

type Props = {
  dataset: Dataset;
  markers: readonly MapItem[];
  aggregated: boolean;
  preview: boolean;
  filterReady: boolean;
  loading: boolean;
  updating: boolean;
  selectedTree: Summary | null;
  canopy: boolean;
  area: Bounds | null;
  /** Null bounds: the view shows no part of the world. */
  onViewport: (bounds: Bounds | null, zoom: number) => void;
  onArea: (bounds: Bounds) => Promise<void> | void;
  /** Lists records that stay grouped at the closest zoom. */
  onGroup: (group: MapGroup) => void;
  /** The optional early map failed before the complete index took over. */
  earlyMapError: boolean;
  onRetryEarlyMap: () => void;
};

export function TreeMap({
  dataset,
  markers,
  aggregated,
  preview,
  filterReady,
  loading,
  updating,
  selectedTree,
  canopy,
  area,
  onArea,
  onViewport,
  onGroup,
  earlyMapError,
  onRetryEarlyMap,
}: Props) {
  const controller = useAtlasController();
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const visibleLayers = useRef(new Map<string, L.Layer>());
  // Tree dots are drawn without hit areas; the map finds the nearest one (see map-hit.ts).
  const dotTrees = useRef(new Map<string, Summary>());
  const [canopyError, setCanopyError] = useState(false);
  const [basemapError, setBasemapError] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [liveViewport, setLiveViewport] = useState<{ bounds: Bounds | null; zoom: number }>({
    bounds: null,
    zoom: 12,
  });
  const reportViewport = useEffectEvent(onViewport);
  const listGroup = useEffectEvent(onGroup);
  const applyArea = useEffectEvent(onArea);
  const retryEarlyMap = useEffectEvent(onRetryEarlyMap);
  const [mapMessage, setMapMessage] = useState("");
  const areaKey = area?.join(",") ?? "";

  useEffect(() => {
    if (host.current === null) return undefined;
    // Let the first fitBounds set the camera. Starting at a fixed city also
    // downloads a full set of unrelated tiles on every link and retry.
    const map = L.map(host.current, {
      preferCanvas: true,
      scrollWheelZoom: true,
      zoomControl: false,
      maxZoom: maxMapZoom,
      worldCopyJump: true,
    });
    mapRef.current = map;
    setMapReady(true);

    const ZoomControl = L.Control.extend({
      options: { position: "topleft" },
      onAdd() {
        const container = L.DomUtil.create("div", "leaflet-control-zoom leaflet-bar");
        const zoomInButton = L.DomUtil.create("a", "leaflet-control-zoom-in", container);
        zoomInButton.href = "#";
        zoomInButton.title = "Zoom in";
        zoomInButton.setAttribute("role", "button");
        zoomInButton.setAttribute("aria-label", "Zoom in");
        zoomInButton.innerHTML = '<span aria-hidden="true">+</span>';
        const zoomOutButton = L.DomUtil.create("a", "leaflet-control-zoom-out", container);
        zoomOutButton.href = "#";
        zoomOutButton.title = "Zoom out";
        zoomOutButton.setAttribute("role", "button");
        zoomOutButton.setAttribute("aria-label", "Zoom out");
        zoomOutButton.innerHTML = '<span aria-hidden="true">−</span>';
        const updateDisabled = () => {
          const atMin = map.getZoom() <= map.getMinZoom();
          const atMax = map.getZoom() >= map.getMaxZoom();
          zoomOutButton.classList.toggle("leaflet-disabled", atMin);
          zoomOutButton.setAttribute("aria-disabled", String(atMin));
          zoomInButton.classList.toggle("leaflet-disabled", atMax);
          zoomInButton.setAttribute("aria-disabled", String(atMax));
        };
        updateDisabled();
        map.on("zoomend zoomlevelschange", updateDisabled);
        L.DomEvent.disableClickPropagation(container);
        L.DomEvent.on(zoomInButton, "click", (event) => {
          L.DomEvent.preventDefault(event);
          if (zoomInButton.getAttribute("aria-disabled") === "true") return;
          void controller.dispatch(
            { type: "map.zoomIn", levels: event instanceof MouseEvent && event.shiftKey ? 3 : 1 },
            { source: "human" },
          );
          if (event instanceof MouseEvent && event.detail > 0) map.getContainer().focus();
        });
        L.DomEvent.on(zoomOutButton, "click", (event) => {
          L.DomEvent.preventDefault(event);
          if (zoomOutButton.getAttribute("aria-disabled") === "true") return;
          void controller.dispatch(
            { type: "map.zoomOut", levels: event instanceof MouseEvent && event.shiftKey ? 3 : 1 },
            { source: "human" },
          );
          if (event instanceof MouseEvent && event.detail > 0) map.getContainer().focus();
        });
        return container;
      },
    });
    const zoomControl = new ZoomControl();
    zoomControl.addTo(map);

    // Leaflet creates div badges and anchor zoom buttons. Only the anchors implement Enter.
    const surface = map.getContainer();
    function activateButton(event: KeyboardEvent) {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const badge = target.classList.contains("inventory-cluster");
      if (!badge && !target.matches(".leaflet-control-zoom a")) return;
      if (event.key !== " " && !(badge && event.key === "Enter")) return;
      event.preventDefault();
      if (event.repeat) return;
      target.click();
      // Zoom replaces the focused badge. Group actions already focus the resulting list.
      if (badge && !target.classList.contains("inventory-group"))
        surface.focus({ preventScroll: true });
    }
    // Keep the entire 44px badge surface available. On a narrow map the Leaflet
    // controls share a toolbar outside the draggable pane.
    const controls = surface.parentElement ?? surface;
    const dock = controls.querySelector(".zoom-dock");
    const zoomButtons = zoomControl.getContainer();
    const corner = zoomButtons?.parentElement;
    const narrow = window.matchMedia("(max-width: 700px)");
    function placeZoom() {
      const parent = narrow.matches ? dock : corner;
      if (parent && zoomButtons && zoomButtons.parentElement !== parent) parent.append(zoomButtons);
    }
    placeZoom();
    narrow.addEventListener("change", placeZoom);
    controls.addEventListener("keydown", activateButton);

    const layers = visibleLayers.current;
    const dots = dotTrees.current;
    // The selected tree is drawn above cluster badges (marker pane 600).
    map.createPane("selection").style.zIndex = "650";
    const coarse = window.matchMedia("(pointer: coarse)");
    function dotAt(event: L.LeafletMouseEvent, radius: number): Summary | null {
      const points: { x: number; y: number; item: Summary }[] = [];
      for (const tree of dots.values()) {
        if (tree.position === null) continue;
        const at = map.latLngToContainerPoint([tree.position[1], tree.position[0]]);
        points.push({ x: at.x, y: at.y, item: tree });
      }
      return nearestDot(points, event.containerPoint.x, event.containerPoint.y, radius);
    }
    map.on("click", (event: L.LeafletMouseEvent) => {
      const tree = dotAt(event, hitRadius(event.originalEvent, coarse.matches));
      if (tree !== null) {
        void controller.dispatch(
          { type: "tree.select", treeKey: `${tree.dataset}:${tree.sourceId}` },
          { source: "human", activation: activation(map.getContainer(), event.originalEvent) },
        );
      }
    });
    let hoveredTreeKey: string | null = null;
    const tooltip = L.tooltip({ className: "tree-tooltip", direction: "top", offset: [0, -6] });
    function clearTooltip() {
      if (hoveredTreeKey === null) return;
      hoveredTreeKey = null;
      tooltip.remove();
      map.getContainer().style.cursor = "";
      controller.updateState((state) => ({
        ...state,
        map: { ...state.map, hoveredTreeKey: null },
      }));
    }
    const unregister = controller.registerHandlers({
      "map.hoverTree": ({ treeKey }) => {
        if (treeKey === null) {
          clearTooltip();
          return { ok: true };
        }
        const tree = [...dots.values()].find((dot) => `${dot.dataset}:${dot.sourceId}` === treeKey);
        if (!tree?.position)
          return { ok: false, code: "not_found", message: "No visible dot matches this tree." };
        hoveredTreeKey = treeKey;
        const label = document.createElement("span");
        label.textContent = tree.commonName ?? tree.scientificName ?? `Record ${tree.sourceId}`;
        tooltip.setLatLng([tree.position[1], tree.position[0]]).setContent(label);
        if (!map.hasLayer(tooltip)) tooltip.addTo(map);
        map.getContainer().style.cursor = "pointer";
        controller.updateState((state) => ({
          ...state,
          map: { ...state.map, hoveredTreeKey: treeKey },
        }));
        return { ok: true };
      },
      "map.panBy": ({ x, y }) => {
        const center = map.unproject(map.project(map.getCenter()).add([x, y]));
        map.panTo(map.wrapLatLng(center), { animate: false });
        return { ok: true, waitForRender: true };
      },
      "map.zoomAround": ({ x, y, zoom }) => {
        map.setZoomAround(L.point(x, y), zoom, { animate: false });
        return { ok: true, waitForRender: true };
      },
    });
    map.on("mousemove", (event: L.LeafletMouseEvent) => {
      const tree = dotAt(event, mouseHitRadius);
      const treeKey = tree === null ? null : `${tree.dataset}:${tree.sourceId}`;
      if (treeKey !== hoveredTreeKey)
        void controller.dispatch({ type: "map.hoverTree", treeKey }, { source: "human" });
    });
    function leaveMap() {
      if (hoveredTreeKey !== null)
        void controller.dispatch({ type: "map.hoverTree", treeKey: null }, { source: "human" });
    }
    // A redraw can replace the hovered Leaflet layer before mouseout bubbles.
    const container = map.getContainer();
    container.addEventListener("pointerleave", leaveMap);
    container.addEventListener("pointercancel", leaveMap);
    map.on("mouseout", leaveMap);
    map.on("movestart", clearTooltip);
    map.on("layerremove", (event: L.LayerEvent) => {
      if (
        hoveredTreeKey !== null &&
        event.layer instanceof L.CircleMarker &&
        tooltip.getLatLng()?.equals(event.layer.getLatLng())
      )
        clearTooltip();
    });
    map.on("moveend", () => {
      setMapMessage("");
      const bounds = viewportBounds(map);
      const zoom = map.getZoom();
      setLiveViewport({ bounds, zoom });
      reportViewport(bounds, zoom);
    });
    const basemap = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: `&copy; <a href="${basemapUrl}">OpenStreetMap</a> contributors`,
      maxZoom: maxMapZoom,
    });
    basemap.on("loading", () => setBasemapError(false));
    basemap.on("tileerror", () => setBasemapError(true));
    basemap.addTo(map);
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(host.current);
    // The attribution is a licence obligation; it wraps on narrow maps (Copernicus credit), so the
    // key and the messages above it are placed from its measured height, never over it.
    const panel = host.current.parentElement;
    const credit = map.attributionControl.getContainer();
    const placement = new ResizeObserver(() => {
      const height = credit?.getBoundingClientRect().height ?? 0;
      const key = panel?.querySelector(".map-key")?.getBoundingClientRect().height ?? 0;
      panel?.style.setProperty("--attribution-height", `${Math.ceil(height)}px`);
      panel?.style.setProperty("--map-key-height", `${Math.ceil(key)}px`);
    });
    if (credit !== undefined) placement.observe(credit);
    const keyElement = panel?.querySelector(".map-key");
    if (keyElement) placement.observe(keyElement);
    return () => {
      narrow.removeEventListener("change", placeZoom);
      controls.removeEventListener("keydown", activateButton);
      unregister();
      container.removeEventListener("pointerleave", leaveMap);
      container.removeEventListener("pointercancel", leaveMap);
      clearTooltip();
      observer.disconnect();
      placement.disconnect();
      // Remove paths before their canvas renderer, so their final redraw is cancelled by map.remove().
      map.eachLayer((layer) => {
        if (layer instanceof L.Path) map.removeLayer(layer);
      });
      map.remove();
      mapRef.current = null;
      setMapReady(false);
      controller.updateState((state) => ({
        ...state,
        map: {
          ...state.map,
          ready: false,
          filterReady: false,
          canSearchArea: false,
          size: null,
          markerCount: 0,
          markers: [],
        },
      }));
      layers.clear();
      dots.clear();
    };
  }, [controller]);

  useEffect(() => {
    const parts =
      areaKey === "" ? (dataset.viewBounds ?? dataset.bounds) : areaKey.split(",").map(Number);
    const [w, s, e, n] = parts;
    if (w !== undefined && s !== undefined && e !== undefined && n !== undefined)
      mapRef.current?.fitBounds(
        [
          [s, w],
          [n, e],
        ],
        { animate: false, padding: areaKey === "" ? [25, 25] : [0, 0] },
      );
  }, [areaKey, dataset]);

  useEffect(() => {
    const map = mapRef.current;
    if (map === null) return undefined;
    const [w, s, e, n] = dataset.bounds;
    const bounds: L.LatLngBoundsExpression = [
      [s, w],
      [n, e],
    ];
    const outline = L.rectangle(bounds, {
      color: "#735f41",
      weight: 2,
      dashArray: "6 6",
      fill: false,
      interactive: false,
    }).addTo(map);
    return () => {
      outline.remove();
    };
  }, [dataset]);

  useEffect(() => {
    const map = mapRef.current;
    if (map === null) return;
    const layers = visibleLayers.current;
    const next = new Set<string>();
    for (const item of markers) {
      // Cluster IDs are local to a filtered index. Include their rendered content and action.
      const key = `${dataset.release}:${JSON.stringify(item)}`;
      next.add(key);
      if (layers.has(key)) continue;
      if (item.kind === "cluster") {
        const label = document.createElement("span");
        label.className = "cluster-count";
        label.textContent = (
          item.count >= 10_000 && item.count < 1_000_000 ? compactWhole : compact
        ).format(item.count);
        const name = item.members
          ? `${item.count.toLocaleString("en")} records too close to separate; list them`
          : `${item.count.toLocaleString("en")} records; zoom in`;
        const marker = L.marker([item.position[1], item.position[0]], {
          icon: L.divIcon({
            className: item.members ? "inventory-cluster inventory-group" : "inventory-cluster",
            html: label,
            iconSize: [44, 44],
            iconAnchor: [22, 22],
          }),
          title: name,
          keyboard: true,
        }).addTo(map);
        marker
          .getElement()
          ?.setAttribute(
            "aria-label",
            name.startsWith(label.textContent) ? name : label.textContent + ", " + name,
          );
        marker.on("click", () => {
          if (item.members) {
            void controller.dispatch(
              { type: "group.open", group: { id: item.id, part: item.part ?? null } },
              { source: "human" },
            );
            return;
          }
          void controller.dispatch(
            {
              type: "map.zoomCluster",
              position: item.position,
              zoom: Math.min(maxMapZoom, Math.max(map.getZoom() + 1, item.zoom)),
            },
            { source: "human" },
          );
        });
        layers.set(key, marker);
        continue;
      }
      const tree = item.tree;
      if (tree.position === null) continue;
      const marker = L.circleMarker([tree.position[1], tree.position[0]], {
        radius: 4,
        color: "#1e543c",
        fillColor: "#438a5e",
        fillOpacity: 0.8,
        weight: 1,
        interactive: false,
      });
      dotTrees.current.set(key, tree);
      marker.addTo(map);
      layers.set(key, marker);
    }
    for (const [key, layer] of layers) {
      if (!next.has(key)) {
        layer.remove();
        layers.delete(key);
        dotTrees.current.delete(key);
      }
    }
  }, [controller, markers, dataset.release]);

  useEffect(() => {
    const map = mapRef.current;
    if (map === null || selectedTree === null || selectedTree.position === null) return undefined;
    const position: L.LatLngTuple = [selectedTree.position[1], selectedTree.position[0]];
    const marker = L.circleMarker(position, {
      pane: "selection",
      interactive: false,
      radius: 9,
      color: "#713e20",
      fillColor: "#efac60",
      fillOpacity: 1,
      weight: 3,
    }).addTo(map);
    if (!map.getBounds().contains(position)) map.panTo(position, { animate: false });
    return () => {
      marker.remove();
    };
  }, [selectedTree]);

  useEffect(() => {
    const map = mapRef.current;
    if (map === null || !canopy) return undefined;
    const layer = L.tileLayer.wms("https://mapserver.dataspace.copernicus.eu/ogc", {
      layers: "UA_STL_2021_VECTOR",
      format: "image/png",
      transparent: true,
      version: "1.3.0",
      opacity: 0.55,
      attribution: `European Union’s Copernicus Land Monitoring Service information · <a href="${canopyUrl}">Street Tree Layer 2021</a>`,
    });
    layer.on("tileerror", () => setCanopyError(true));
    layer.on("loading", () => setCanopyError(false));
    layer.addTo(map);
    return () => {
      layer.remove();
    };
  }, [canopy]);

  useEffect(() => {
    const size = mapRef.current?.getSize();
    controller.updateState((current) => ({
      ...current,
      map: {
        ...current.map,
        ready: mapReady,
        earlyMapError,
        preview,
        filterReady,
        aggregated,
        viewport: liveViewport.bounds,
        zoom: liveViewport.zoom,
        area,
        canSearchArea: mapReady && liveViewport.bounds !== null,
        hasViewBounds: dataset.viewBounds !== undefined,
        size: size ? [size.x, size.y] : null,
        markerCount: markers.length,
        markers: [...markers],
      },
    }));
  }, [
    aggregated,
    area,
    controller,
    dataset.viewBounds,
    earlyMapError,
    liveViewport,
    mapReady,
    markers,
    preview,
    filterReady,
  ]);

  const handleZoomIn = useEffectEvent((levels = 1) => {
    const map = mapRef.current;
    if (map === null) {
      return { ok: false as const, code: "unavailable" as const, message: "Map is not ready." };
    }
    map.setZoom(Math.min(maxMapZoom, map.getZoom() + levels), { animate: false });
    return { ok: true as const, waitForRender: true };
  });

  const handleZoomOut = useEffectEvent((levels = 1) => {
    const map = mapRef.current;
    if (map === null) {
      return { ok: false as const, code: "unavailable" as const, message: "Map is not ready." };
    }
    map.setZoom(Math.max(map.getMinZoom(), map.getZoom() - levels), { animate: false });
    return { ok: true as const, waitForRender: true };
  });

  const handleSetViewport = useEffectEvent((bounds: Bounds, zoom?: number) => {
    const map = mapRef.current;
    if (map === null) {
      return { ok: false as const, code: "unavailable" as const, message: "Map is not ready." };
    }
    const [w, s, e, n] = bounds;
    if (zoom !== undefined) {
      map.setView([(s + n) / 2, (w + e) / 2], Math.min(maxMapZoom, zoom), { animate: false });
    } else {
      map.fitBounds(
        [
          [s, w],
          [n, e],
        ],
        { animate: false, padding: [0, 0] },
      );
    }
    return { ok: true as const, waitForRender: true };
  });

  const handleSetCenterZoom = useEffectEvent((center: Position, zoom: number) => {
    const map = mapRef.current;
    if (map === null) {
      return { ok: false as const, code: "unavailable" as const, message: "Map is not ready." };
    }
    map.setView([center[1], center[0]], Math.min(maxMapZoom, zoom), { animate: false });
    return { ok: true as const, waitForRender: true };
  });

  const handleZoomCluster = useEffectEvent((position: Position, zoom: number) => {
    const map = mapRef.current;
    if (map === null) {
      return { ok: false as const, code: "unavailable" as const, message: "Map is not ready." };
    }
    map.setView([position[1], position[0]], Math.min(maxMapZoom, zoom), { animate: false });
    return { ok: true as const, waitForRender: true };
  });

  const handleOpenGroup = useEffectEvent((group: MapGroup) => {
    const target = markers.find(
      (item) =>
        item.kind === "cluster" &&
        item.members &&
        item.id === group.id &&
        (item.part ?? null) === group.part,
    );
    if (target === undefined || target.kind !== "cluster") {
      return {
        ok: false as const,
        code: "not_found" as const,
        message: `No rendered map group matches id=${group.id} part=${group.part ?? "null"}.`,
      };
    }
    const map = mapRef.current;
    if (map !== null && map.getZoom() < maxMapZoom) {
      map.setView([target.position[1], target.position[0]], maxMapZoom, { animate: false });
    }
    listGroup(group);
    return { ok: true as const, waitForRender: true };
  });

  const handleSearchThisArea = useEffectEvent(async () => {
    const map = mapRef.current;
    if (map === null) {
      return { ok: false as const, code: "unavailable" as const, message: "Map is not ready." };
    }
    const bounds = viewportBounds(map);
    if (bounds === null) {
      setMapMessage("Move the map back over the world to search an area.");
      return {
        ok: false as const,
        code: "unavailable" as const,
        message: "Move the map back over the world to search an area.",
      };
    }
    await applyArea(bounds);
    return { ok: true as const, waitForRender: true };
  });

  /** The opening view frames the city; distant source records lie outside it (issue #8). */
  const handleShowAllRecords = useEffectEvent(() => {
    const map = mapRef.current;
    if (map === null) {
      return { ok: false as const, code: "unavailable" as const, message: "Map is not ready." };
    }
    const [w, s, e, n] = dataset.bounds;
    map.fitBounds(
      [
        [s, w],
        [n, e],
      ],
      { animate: false, padding: [25, 25] },
    );
    return { ok: true as const, waitForRender: true };
  });

  const handleRetryEarlyMap = useEffectEvent(() => {
    retryEarlyMap();
    return { ok: true as const, waitForRender: true };
  });

  useEffect(
    () =>
      controller.registerHandlers({
        "map.zoomIn": (action) => handleZoomIn(action.levels),
        "map.zoomOut": (action) => handleZoomOut(action.levels),
        "map.setViewport": (action) => handleSetViewport(action.bounds, action.zoom),
        "map.setCenterZoom": (action) => handleSetCenterZoom(action.center, action.zoom),
        "map.zoomCluster": (action) => handleZoomCluster(action.position, action.zoom),
        "group.open": (action) => handleOpenGroup(action.group),
        "map.searchThisArea": () => handleSearchThisArea(),
        "map.showAllRecords": () => handleShowAllRecords(),
        "map.retryEarlyMap": () => handleRetryEarlyMap(),
      }),
    [controller],
  );

  return (
    <section
      className="map-panel"
      aria-label="Tree map"
      aria-busy={loading || updating}
      data-city={dataset.id}
      data-filter-ready={filterReady}
      data-marker-count={markers.length}
    >
      <div
        ref={host}
        className="map"
        aria-label="Interactive map. Use the result list for keyboard access to trees."
      />
      <div className="map-actions">
        <div className="zoom-dock" />
        <button
          className="area-button"
          onClick={() => {
            void controller.dispatch({ type: "map.searchThisArea" }, { source: "human" });
          }}
        >
          Search this area <span aria-hidden="true">↗</span>
        </button>
        {dataset.viewBounds !== undefined && (
          <button
            className="extent-button"
            onClick={() => {
              void controller.dispatch({ type: "map.showAllRecords" }, { source: "human" });
            }}
          >
            Show all records
          </button>
        )}
      </div>
      <div className="map-key">
        <span>
          <i className="tree-dot" /> Tree record
        </span>
        <span>
          <i className="coverage-line" /> Record extent
        </span>
        <label>
          <input
            type="checkbox"
            title="Copernicus Street Tree Layer 2021"
            checked={canopy}
            onChange={(event) => {
              void controller.dispatch(
                { type: "canopy.set", enabled: event.target.checked },
                { source: "human" },
              );
            }}
          />
          <i className="canopy-swatch" /> Canopy
        </label>
        {(basemapError || (canopy && canopyError)) && (
          <p className="map-alert" aria-live="polite">
            {basemapError
              ? canopy && canopyError
                ? "Street map and canopy"
                : "Street map"
              : "Canopy"}{" "}
            tiles unavailable. Records still listed.
          </p>
        )}
      </div>
      {loading && (
        <p className="map-loading">Opening {dataset.city}… You can still move the map.</p>
      )}
      {!loading && preview && (
        <p className="cluster-hint">The map is not filtered by your search yet</p>
      )}
      {!loading && !preview && aggregated && (
        <p className="cluster-hint">
          {markers.some((item) => item.kind === "cluster" && item.members)
            ? "Square badges hold records too close to separate. Select one to list them."
            : "Round badges count nearby records. Zoom in to separate them."}
        </p>
      )}
      {earlyMapError && (
        <div className="map-early-error notice" data-tone="error">
          <h2>Early map data could not load</h2>
          <p>The map will show records when the complete inventory is ready.</p>
          <button
            className="primary"
            onClick={() => {
              void controller.dispatch({ type: "map.retryEarlyMap" }, { source: "human" });
            }}
          >
            Try again
          </button>
        </div>
      )}
      {mapMessage !== "" && (
        <p className="map-message" aria-live="polite">
          {mapMessage}
        </p>
      )}
    </section>
  );
}

function viewportBounds(map: L.Map): Bounds | null {
  const bounds = map.getBounds();
  return normalizeViewport(
    bounds.getWest(),
    bounds.getSouth(),
    bounds.getEast(),
    bounds.getNorth(),
  );
}
