import { activation } from "./trigger-motion.ts";
import type { Activation } from "./trigger-motion.ts";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import L from "leaflet";
import type { Bounds, Dataset } from "./domain.ts";
import { maxMapZoom } from "./index-format.ts";
import type { MapGroup, MapItem, Summary } from "./index-format.ts";
import { normalizeViewport } from "./viewport.ts";
import { hitRadius, mouseHitRadius, nearestDot } from "./map-hit.ts";

import "leaflet/dist/leaflet.css";

type Props = {
  dataset: Dataset;
  markers: readonly MapItem[];
  aggregated: boolean;
  preview: boolean;
  loading: boolean;
  updating: boolean;
  selectedTree: Summary | null;
  canopy: boolean;
  onCanopy: (canopy: boolean) => void;
  area: Bounds | null;
  onSelect: (tree: Summary, source: Activation) => void;
  /** Null bounds: the view shows no part of the world. */
  onViewport: (bounds: Bounds | null, zoom: number) => void;
  onArea: (bounds: Bounds) => void;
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
  loading,
  updating,
  selectedTree,
  canopy,
  onCanopy,
  area,
  onSelect,
  onArea,
  onViewport,
  onGroup,
  earlyMapError,
  onRetryEarlyMap,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const visibleLayers = useRef(new Map<string, L.Layer>());
  // Tree dots are drawn without hit areas; the map finds the nearest one (see map-hit.ts).
  const dotTrees = useRef(new Map<string, Summary>());
  const [canopyError, setCanopyError] = useState(false);
  const [basemapError, setBasemapError] = useState(false);
  const select = useEffectEvent(onSelect);
  const reportViewport = useEffectEvent(onViewport);
  const listGroup = useEffectEvent(onGroup);
  const [mapMessage, setMapMessage] = useState("");
  const areaKey = area?.join(",") ?? "";

  useEffect(() => {
    if (host.current === null) return undefined;
    const map = L.map(host.current, {
      preferCanvas: true,
      scrollWheelZoom: true,
      zoomControl: true,
      maxZoom: maxMapZoom,
      worldCopyJump: true,
    }).setView([48.207, 16.394], 15);
    mapRef.current = map;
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
      if (tree !== null) select(tree, activation(map.getContainer(), event.originalEvent));
    });
    const tooltip = L.tooltip({ className: "tree-tooltip", direction: "top", offset: [0, -6] });
    map.on("mousemove", (event: L.LeafletMouseEvent) => {
      const tree = dotAt(event, mouseHitRadius);
      map.getContainer().style.cursor = tree === null ? "" : "pointer";
      if (tree === null || tree.position === null) {
        tooltip.remove();
        return;
      }
      const label = document.createElement("span");
      label.textContent = tree.commonName ?? tree.scientificName ?? `Record ${tree.sourceId}`;
      tooltip.setLatLng([tree.position[1], tree.position[0]]).setContent(label);
      if (!map.hasLayer(tooltip)) tooltip.addTo(map);
    });
    map.on("mouseout", () => tooltip.remove());
    map.on("moveend", () => {
      setMapMessage("");
      reportViewport(viewportBounds(map), map.getZoom());
    });
    const basemap = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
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
      observer.disconnect();
      placement.disconnect();
      // Remove paths before their canvas renderer, so their final redraw is cancelled by map.remove().
      map.eachLayer((layer) => {
        if (layer instanceof L.Path) map.removeLayer(layer);
      });
      map.remove();
      mapRef.current = null;
      layers.clear();
      dots.clear();
    };
  }, []);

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
    // "843", "4.1K", "46K", "1.1M": four characters at most, so the count fits its 44 px badge.
    const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
    const compactWhole = new Intl.NumberFormat("en", {
      notation: "compact",
      maximumFractionDigits: 0,
    });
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
        marker.getElement()?.setAttribute("aria-label", name);
        marker.on("click", () => {
          const position: L.LatLngTuple = [item.position[1], item.position[0]];
          if (item.members) {
            // No zoom separates these records. List exactly them; keep the search area.
            if (map.getZoom() < maxMapZoom) map.setView(position, maxMapZoom, { animate: false });
            listGroup({ id: item.id, part: item.part ?? null });
            return;
          }
          map.setView(position, Math.min(maxMapZoom, Math.max(map.getZoom() + 1, item.zoom)), {
            animate: false,
          });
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
  }, [markers, dataset.release]);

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
      attribution:
        'European Union’s Copernicus Land Monitoring Service information · <a href="https://land.copernicus.eu/en/products/urban-atlas/street-tree-layer-stl-2021">Street Tree Layer 2021</a>',
    });
    layer.on("tileerror", () => setCanopyError(true));
    layer.on("loading", () => setCanopyError(false));
    layer.addTo(map);
    return () => {
      layer.remove();
    };
  }, [canopy]);

  /** The opening view frames the city; distant source records lie outside it (issue #8). */
  function showAllRecords() {
    const [w, s, e, n] = dataset.bounds;
    mapRef.current?.fitBounds(
      [
        [s, w],
        [n, e],
      ],
      { animate: false, padding: [25, 25] },
    );
  }

  function searchArea() {
    const map = mapRef.current;
    if (map === null) return;
    const bounds = viewportBounds(map);
    if (bounds === null) setMapMessage("Move the map back over the world to search an area.");
    else onArea(bounds);
  }

  return (
    <section
      className="map-panel"
      aria-label="Tree map"
      aria-busy={loading || updating}
      data-city={dataset.id}
      data-filter-ready={!preview}
      data-marker-count={markers.length}
    >
      <div
        ref={host}
        className="map"
        aria-label="Interactive map. Use the result list for keyboard access to trees."
      />
      <button className="area-button" onClick={searchArea}>
        Search this area <span aria-hidden="true">↗</span>
      </button>
      {dataset.viewBounds !== undefined && (
        <button className="extent-button" onClick={showAllRecords}>
          Show all records
        </button>
      )}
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
            onChange={(event) => onCanopy(event.target.checked)}
          />
          <i className="canopy-swatch" /> Canopy
        </label>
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
          <button className="primary" onClick={onRetryEarlyMap}>
            Try again
          </button>
        </div>
      )}
      {mapMessage !== "" && (
        <p className="map-message" aria-live="polite">
          {mapMessage}
        </p>
      )}
      {(basemapError || (canopy && canopyError)) && (
        <p className="map-alert" aria-live="polite">
          {basemapError ? "Street-map tiles could not load. " : ""}
          {canopy && canopyError ? "Canopy tiles could not load. " : ""}
          The record list can be used without map tiles.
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
