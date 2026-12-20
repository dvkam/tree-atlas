import { Component, lazy, Suspense, useEffect, useEffectEvent, useState } from "react";
import type { ComponentProps, ComponentType, ErrorInfo, ReactNode } from "react";
import type { DatasetId } from "./domain.ts";
import { useAtlasController } from "./interaction-api.ts";
import type { TreeMap } from "./map.tsx";

type MapProps = ComponentProps<typeof TreeMap>;
function loadMap(): ComponentType<MapProps> {
  return lazy(async () => ({ default: (await import("./map.tsx")).TreeMap }));
}

type BoundaryProps = { children: ReactNode; fallback: ReactNode; onError: () => void };
/** Contains a failed map chunk or map error to the map region; search and list keep working. */
class MapBoundary extends Component<BoundaryProps, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  override componentDidCatch(_error: Error, _info: ErrorInfo): void {
    /* No telemetry. The fallback explains the failure. */
    this.props.onError();
  }
  override render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/**
 * The map, loaded separately from the search. Its loading and failure states stay inside the
 * map region. Try again requests the map code anew.
 */
export function MapRegion({
  city,
  children,
}: {
  city: DatasetId;
  /** Renders the loaded map component with its props. */
  children: (map: ComponentType<MapProps>) => ReactNode;
}) {
  const controller = useAtlasController();
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [mapComponent, setMapComponent] = useState(loadMap);

  const handleRetryLoad = useEffectEvent(() => {
    setLoadError(false);
    setMapComponent(loadMap);
    setAttempt((value) => value + 1);
    return { ok: true as const, waitForRender: true };
  });

  useEffect(() => {
    controller.updateState((current) => ({
      ...current,
      map: { ...current.map, loadError },
    }));
  }, [controller, loadError]);

  useEffect(
    () =>
      controller.registerHandlers({
        "map.retryLoad": () => handleRetryLoad(),
      }),
    [controller],
  );

  return (
    <MapBoundary
      key={attempt}
      onError={() => setLoadError(true)}
      fallback={
        <section className="map-panel map-failed" aria-label="Tree map" data-city={city}>
          <div className="map-failure notice" data-tone="error">
            <h2>The map could not load</h2>
            <p>Search and the record list still work without it.</p>
            <button
              className="primary"
              onClick={() => {
                void controller.dispatch({ type: "map.retryLoad" }, { source: "human" });
              }}
            >
              Try again
            </button>
          </div>
        </section>
      }
    >
      <Suspense
        fallback={
          <section className="map-panel loading" aria-label="Tree map" aria-busy="true">
            <p className="map-loading">Opening the map…</p>
          </section>
        }
      >
        {children(mapComponent)}
      </Suspense>
    </MapBoundary>
  );
}
