import { Component, lazy, Suspense, useState } from "react";
import type { ComponentProps, ComponentType, ErrorInfo, ReactNode } from "react";
import type { DatasetId } from "./domain.ts";
import type { TreeMap } from "./map.tsx";

type MapProps = ComponentProps<typeof TreeMap>;
function loadMap(): ComponentType<MapProps> {
  return lazy(async () => ({ default: (await import("./map.tsx")).TreeMap }));
}

type BoundaryProps = { children: ReactNode; fallback: ReactNode };
/** Contains a failed map chunk or map error to the map region; search and list keep working. */
class MapBoundary extends Component<BoundaryProps, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  override componentDidCatch(_error: Error, _info: ErrorInfo): void {
    /* No telemetry. The fallback explains the failure. */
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
  const [attempt, setAttempt] = useState(0);
  const [mapComponent, setMapComponent] = useState(loadMap);
  return (
    <MapBoundary
      key={attempt}
      fallback={
        <section className="map-panel map-failed" aria-label="Tree map" data-city={city}>
          <div className="map-failure notice" data-tone="error">
            <h2>The map could not load</h2>
            <p>Search and the record list still work without it.</p>
            <button
              className="primary"
              onClick={() => {
                setMapComponent(loadMap);
                setAttempt((value) => value + 1);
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
