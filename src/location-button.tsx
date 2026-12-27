import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { Catalogue } from "./places.ts";
import type { Position } from "./domain.ts";
import { LocateIcon } from "./icons.tsx";
import { useAtlasController } from "./interaction-api.ts";
import type { AtlasHandlerOutcome } from "./interaction-api.ts";
import { inventoryAt } from "./local-inventory.ts";
import { viewParams } from "./navigation.ts";
import type { Navigate, ViewState } from "./navigation.ts";

export function LocationButton({
  manifest,
  view,
  navigate,
}: {
  manifest: Catalogue;
  view: ViewState;
  navigate: Navigate;
}) {
  const controller = useAtlasController();
  const [status, setStatus] = useState<{ key: string; message: string; busy: boolean } | null>(
    null,
  );
  const viewKey = JSON.stringify(viewParams(view));
  const locating = useRef<{ key: string } | null>(null);
  // Leaving the view retires its outstanding request, even if Back restores the same URL.
  useLayoutEffect(
    () => () => {
      if (locating.current?.key === viewKey) locating.current = null;
    },
    [viewKey],
  );
  if (status?.busy && status.key !== viewKey) setStatus(null);

  function failure(code: "not_found" | "unavailable", message: string): AtlasHandlerOutcome {
    setStatus({ key: viewKey, message, busy: false });
    return { ok: false, code, message };
  }

  const handleLocate = useEffectEvent(
    async (explicitPosition?: Position): Promise<AtlasHandlerOutcome> => {
      const token = { key: viewKey };
      locating.current = token;
      let position = explicitPosition;
      if (position === undefined) {
        if (!("geolocation" in navigator))
          return failure("unavailable", "Your browser does not provide location access.");
        setStatus({ key: viewKey, message: "Finding your location…", busy: true });
        const found = await new Promise<Position | null>((resolve) => {
          navigator.geolocation.getCurrentPosition(
            ({ coords }) => resolve([coords.longitude, coords.latitude]),
            () => resolve(null),
            { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
          );
        }).catch(() => null);
        if (token !== locating.current)
          return { ok: false, code: "unavailable", message: "Location request was superseded." };
        if (found === null)
          return failure(
            "unavailable",
            "Location was unavailable. You can explore the atlas without sharing it.",
          );
        position = found;
      }

      const place = inventoryAt(manifest.datasets, position, view.city);
      if (place === undefined)
        return failure(
          "not_found",
          "You are outside the available inventory extents. Choose an inventory above to explore its records.",
        );
      const latSpan = 0.0045;
      const lonSpan = latSpan / Math.cos((position[1] * Math.PI) / 180);
      const next: ViewState = {
        city: place.id,
        release: place.release,
        q: "",
        area: [
          position[0] - lonSpan,
          position[1] - latSpan,
          position[0] + lonSpan,
          position[1] + latSpan,
        ],
        tree: null,
        canopy: view.canopy,
      };
      setStatus(null);
      await navigate(next);
      setStatus({
        key: JSON.stringify(viewParams(next)),
        busy: false,
        message: "Showing published records around your location in " + place.city + ".",
      });
      return { ok: true, waitForRender: true };
    },
  );

  useEffect(
    () =>
      controller.registerHandlers({
        "location.nearMe": (action) => handleLocate(action.position),
      }),
    [controller],
  );

  const current = status?.key === viewKey ? status : null;
  useEffect(() => {
    controller.updateState((snapshot) => ({
      ...snapshot,
      location: {
        busy: current?.busy ?? false,
        message: current?.message ?? null,
      },
    }));
  }, [controller, current]);

  return (
    <>
      <button
        className="location-button"
        onClick={() => {
          void controller.dispatch({ type: "location.nearMe" }, { source: "human" });
        }}
      >
        <LocateIcon /> Near me
      </button>
      {current !== null && (
        <p className="small status" aria-live="polite">
          {current.message}
        </p>
      )}
    </>
  );
}
