import { activation } from "./trigger-motion.ts";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import L from "leaflet";
import type { Bounds, Dataset } from "./domain.ts";
import type { MapItem, Summary } from "./index-format.ts";
import { useAtlasController } from "./interaction-api.ts";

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
  area: Bounds | null;
  onViewport: (bounds: Bounds, zoom: number) => void;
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
  area,
  onViewport,
}: Props) {
  const controller = useAtlasController();
  const host = useRef<HTMLDivElement>(null);
  const zoomHost = useRef<HTMLDivElement>(null);
  const creditsHost = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const visibleLayers = useRef(new Map<string, L.Layer>());
  const [canopyError, setCanopyError] = useState(false);
  const [basemapError, setBasemapError] = useState(false);
  const reportViewport = useEffectEvent(onViewport);
  const areaKey = area?.join(",") ?? "";

  useEffect(() => {
    if (host.current === null || !zoomHost.current || !creditsHost.current) return undefined;
    const map = L.map(host.current, {
      preferCanvas: true,
      scrollWheelZoom: true,
      zoomControl: true,
      maxZoom: 19,
      worldCopyJump: true,
    }).setView([48.207, 16.394], 15);
    mapRef.current = map;
    // Keep Leaflet's accessible controls and live layer attribution outside the marker hit area.
    const zoomButtons = map.zoomControl.getContainer();
    const credits = map.attributionControl.getContainer();
    if (zoomButtons) zoomHost.current.append(zoomButtons);
    if (credits) creditsHost.current.append(credits);

    const zoomInButton = zoomButtons?.querySelector(".leaflet-control-zoom-in");
    const zoomOutButton = zoomButtons?.querySelector(".leaflet-control-zoom-out");
    const handleZoomInClick = (event: Event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      void controller.dispatch({ type: "map.zoomIn" }, { source: "human" });
    };
    const handleZoomOutClick = (event: Event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      void controller.dispatch({ type: "map.zoomOut" }, { source: "human" });
    };
    zoomInButton?.addEventListener("click", handleZoomInClick, true);
    zoomOutButton?.addEventListener("click", handleZoomOutClick, true);

    const layers = visibleLayers.current;
    map.on("moveend", () => {
      const bounds = viewportBounds(map);
      const zoom = map.getZoom();
      reportViewport(bounds, zoom);
    });
    const basemap = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    });
    basemap.on("loading", () => setBasemapError(false));
    basemap.on("tileerror", () => setBasemapError(true));
    basemap.addTo(map);
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(host.current);
    return () => {
      zoomInButton?.removeEventListener("click", handleZoomInClick, true);
      zoomOutButton?.removeEventListener("click", handleZoomOutClick, true);
      observer.disconnect();
      // Remove paths before their canvas renderer, so their final redraw is cancelled by map.remove().
      map.eachLayer((layer) => {
        if (layer instanceof L.Path) map.removeLayer(layer);
      });
      map.remove();
      mapRef.current = null;
      layers.clear();
    };
  }, [controller]);

  useEffect(() => {
    return controller.registerHandlers({
      "map.zoomIn": () => {
        const map = mapRef.current;
        if (map === null) {
          return { ok: false, code: "action_unavailable", message: "Map is not ready." };
        }
        map.zoomIn(1, { animate: false });
        return { ok: true };
      },
      "map.zoomOut": () => {
        const map = mapRef.current;
        if (map === null) {
          return { ok: false, code: "action_unavailable", message: "Map is not ready." };
        }
        map.zoomOut(1, { animate: false });
        return { ok: true };
      },
      "map.setViewport": (action) => {
        const map = mapRef.current;
        if (map === null) {
          return { ok: false, code: "action_unavailable", message: "Map is not ready." };
        }
        const [w, s, e, n] = action.bounds;
        map.fitBounds(
          [
            [s, w],
            [n, e],
          ],
          { animate: false, padding: [0, 0] },
        );
        if (action.zoom !== undefined) {
          map.setZoom(action.zoom, { animate: false });
        }
        return { ok: true };
      },
      "map.setCenterZoom": (action) => {
        const map = mapRef.current;
        if (map === null) {
          return { ok: false, code: "action_unavailable", message: "Map is not ready." };
        }
        map.setView([action.center[1], action.center[0]], action.zoom, { animate: false });
        return { ok: true };
      },
      "map.searchThisArea": () => {
        const map = mapRef.current;
        if (map === null) {
          return { ok: false, code: "action_unavailable", message: "Map is not ready." };
        }
        const bounds = viewportBounds(map);
        return controller
          .dispatch({ type: "map.setArea", area: bounds })
          .then((result) =>
            result.ok
              ? { ok: true }
              : { ok: false, code: "execution_failed", message: result.message },
          );
      },
    });
  }, [controller]);

  useEffect(() => {
    controller.updateState((prev) => ({
      ...prev,
      map: {
        ...prev.map,
        markers,
        basemapError,
        canopyError: canopy && canopyError,
      },
    }));
  }, [controller, markers, basemapError, canopy, canopyError]);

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
    const compact = new Intl.NumberFormat("en", {
      notation: "compact",
      maximumFractionDigits: 1,
    });
    for (const item of markers) {
      // Cluster IDs are local to a filtered index. Include their rendered content and action.
      const key = `${dataset.release}:${JSON.stringify(item)}`;
      next.add(key);
      if (layers.has(key)) continue;
      if (item.kind === "cluster") {
        const label = document.createElement("span");
        label.className = "cluster-count";
        label.textContent = compact.format(item.count);
        const marker = L.marker([item.position[1], item.position[0]], {
          icon: L.divIcon({
            className: "inventory-cluster",
            html: label,
            iconSize: [44, 44],
            iconAnchor: [22, 22],
          }),
          title: `${item.count.toLocaleString("en")} records; open cluster`,
          keyboard: true,
        }).addTo(map);
        marker
          .getElement()
          ?.setAttribute("aria-label", `${item.count.toLocaleString("en")} records; open cluster`);
        marker.on("click", () => {
          const trigger = marker.getElement();
          void controller.dispatch(
            { type: "cluster.open", clusterId: item.id },
            { source: "human", trigger: trigger ?? undefined },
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
      });
      const label = document.createElement("span");
      label.textContent = tree.commonName ?? tree.scientificName ?? `Record ${tree.sourceId}`;
      marker.bindTooltip(label, { className: "tree-tooltip" });
      marker.on("click", (event: L.LeafletMouseEvent) => {
        void controller.dispatch(
          { type: "tree.select", treeKey: `${tree.dataset}:${tree.sourceId}` },
          { source: "human", activation: activation(map.getContainer(), event.originalEvent) },
        );
      });
      marker.addTo(map);
      layers.set(key, marker);
    }
    for (const [key, layer] of layers) {
      if (!next.has(key)) {
        layer.remove();
        layers.delete(key);
      }
    }
  }, [controller, markers, dataset.release]);

  useEffect(() => {
    const map = mapRef.current;
    if (map === null || selectedTree === null || selectedTree.position === null) return undefined;
    const position: L.LatLngTuple = [selectedTree.position[1], selectedTree.position[0]];
    const marker = L.circleMarker(position, {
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

  return (
    <section
      className="map-panel"
      aria-label="Tree map"
      aria-busy={loading || updating}
      data-city={dataset.id}
      data-filter-ready={!preview}
      data-marker-count={markers.length}
    >
      <div className="map-toolbar">
        <div ref={zoomHost} />
        <button
          className="area-button"
          onClick={() => {
            void controller.dispatch({ type: "map.searchThisArea" }, { source: "human" });
          }}
        >
          Search this area <span aria-hidden="true">↗</span>
        </button>
      </div>
      <div
        ref={host}
        className="map"
        aria-label="Interactive map. Use the result list for keyboard access to trees."
      />
      <div className="map-footer">
        <div className="map-key">
          <span>
            <i className="tree-dot" /> Inventory record
          </span>
          <span>
            <i className="coverage-line" /> Published extent
          </span>
          {canopy && (
            <span>
              <i className="canopy-swatch" /> Canopy · 2021
            </span>
          )}
        </div>
        <div ref={creditsHost} className="map-credits" />
        {loading && (
          <output className="map-loading">
            Opening {dataset.city}… You can still move the map.
          </output>
        )}
        {!loading && preview && (
          <p className="cluster-hint">Unfiltered map · groups may extend beyond the view</p>
        )}
        {!loading && !preview && aggregated && (
          <p className="cluster-hint">Select a group to see its records.</p>
        )}
        {(basemapError || (canopy && canopyError)) && (
          <p className="map-alert" aria-live="polite">
            {basemapError ? "Street-map tiles could not load. " : ""}
            {canopy && canopyError ? "Canopy tiles could not load. " : ""}
            The record list can be used without map tiles.
          </p>
        )}
      </div>
    </section>
  );
}

function viewportBounds(map: L.Map): Bounds {
  const bounds = map.getBounds();
  return [
    Math.max(-180, bounds.getWest()),
    Math.max(-85, bounds.getSouth()),
    Math.min(180, bounds.getEast()),
    Math.min(85, bounds.getNorth()),
  ];
}
