import { useEffect, useState } from "react";
import type { Dataset } from "./domain.ts";
import { openProgressiveMap } from "./progressive-map.ts";
import type { ProgressiveMapSession } from "./progressive-map.ts";

export function progressiveMapKey(dataset: Dataset): string {
  return `${dataset.id}:${dataset.release}:${dataset.map?.sha256 ?? "none"}`;
}

type MapState = { key: string; client: ProgressiveMapSession | null; error: string | null };
/**
 * Opens the early spatial catalogue. It is optional: search never waits for it, and it is
 * closed (its download aborted) once `enabled` turns false after the exact index takes over.
 */
export function useProgressiveMap(base: string, dataset: Dataset, enabled: boolean) {
  const [attempt, setAttempt] = useState(0);
  const key = `${progressiveMapKey(dataset)}:${attempt}`;
  const [state, setState] = useState<MapState | null>(null);
  useEffect(() => {
    if (dataset.map === undefined || !enabled) return undefined;
    const controller = new AbortController();
    let client: ProgressiveMapSession | null = null;
    openProgressiveMap(base, dataset, controller.signal).then(
      (created) => {
        if (controller.signal.aborted) {
          created.dispose();
          return;
        }
        client = created;
        setState({ key, client, error: null });
      },
      (error: unknown) => {
        if (!controller.signal.aborted)
          setState({
            key,
            client: null,
            error: error instanceof Error ? error.message : "Map data could not load.",
          });
      },
    );
    return () => {
      controller.abort();
      client?.dispose();
    };
  }, [base, dataset, key, enabled]);
  const current = state?.key === key ? state : null;
  return {
    key: progressiveMapKey(dataset),
    /** Changes on retry, so cached early-map results are not reused across attempts. */
    session: key,
    client: enabled ? (current?.client ?? null) : null,
    error: current?.error ?? null,
    retry: () => setAttempt((value) => value + 1),
  };
}
