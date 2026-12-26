import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { Manifest, Position } from "./domain.ts";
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
  manifest: Manifest;
  view: ViewState;
  navigate: Navigate;
}) {
  const controller = useAtlasController();
  const [locationMessage, setLocationMessage] = useState<{ key: string; text: string } | null>(
    null,
  );
  const [locationBusy, setLocationBusy] = useState(false);
  // A location answer applies only to the view it was requested from (issue #9).
  const viewKey = JSON.stringify(viewParams(view));
  const latestView = useRef(viewKey);
  const locating = useRef(0);
  useEffect(() => {
    latestView.current = viewKey;
  });
  useEffect(
    () => () => {
      locating.current++;
    },
    [],
  );

  async function applyPosition(
    position: Position,
    requestedFrom: string,
  ): Promise<AtlasHandlerOutcome> {
    const place = inventoryAt(manifest.datasets, position);
    if (place === undefined) {
      const text =
        "You are outside the available inventory extents. Choose an inventory above to explore its records.";
      setLocationMessage({ key: requestedFrom, text });
      return { ok: false, code: "not_found", message: text };
    }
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
    await navigate(next);
    setLocationMessage({
      key: JSON.stringify(viewParams(next)),
      text: "Showing published records around your location.",
    });
    return { ok: true, waitForRender: true };
  }

  const handleLocate = useEffectEvent(
    async (explicitPosition?: Position): Promise<AtlasHandlerOutcome> => {
      const token = ++locating.current;
      const requestedFrom = viewKey;
      if (explicitPosition !== undefined) {
        return applyPosition(explicitPosition, requestedFrom);
      }
      if (!("geolocation" in navigator)) {
        const text = "Your browser does not provide location access.";
        setLocationMessage({ key: viewKey, text });
        return { ok: false, code: "unavailable", message: text };
      }
      const stillWanted = () => token === locating.current && latestView.current === requestedFrom;
      setLocationBusy(true);
      setLocationMessage({ key: viewKey, text: "Finding your location…" });
      return new Promise<AtlasHandlerOutcome>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          ({ coords }) => {
            if (token === locating.current) setLocationBusy(false);
            if (!stillWanted()) {
              resolve({
                ok: false,
                code: "unavailable",
                message: "Location request was superseded.",
              });
              return;
            }
            void applyPosition([coords.longitude, coords.latitude], requestedFrom).then(resolve);
          },
          () => {
            if (token === locating.current) setLocationBusy(false);
            const text = "Location was unavailable. You can explore the atlas without sharing it.";
            if (stillWanted()) setLocationMessage({ key: requestedFrom, text });
            resolve({ ok: false, code: "unavailable", message: text });
          },
          { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
        );
      });
    },
  );

  useEffect(
    () =>
      controller.registerHandlers({
        "location.nearMe": (action) => handleLocate(action.position),
      }),
    [controller],
  );

  const locationText = locationMessage?.key === viewKey ? locationMessage.text : "";

  useEffect(() => {
    controller.updateState((current) => ({
      ...current,
      location: {
        busy: locationBusy,
        message: locationText === "" ? null : locationText,
      },
    }));
  }, [controller, locationBusy, locationText]);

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
      {locationText !== "" && (
        <p className="small status" aria-live="polite">
          {locationText}
        </p>
      )}
    </>
  );
}
