import type { Bounds, DatasetId } from "../src/domain.ts";

/**
 * Per-source preparation settings. Anything here that changes release content carries a
 * `normalization` revision. Preparation records the settings in each release's
 * `provenance.json` and in its identity, so `--reuse-unchanged` rebuilds a source whose
 * prepare-time mapping changed and keeps every other release byte-identical.
 */
export type SourceSettings = {
  /** Bump when this source's prepare-time adapter or view changes. */
  normalization: string;
  /** Opening map view; `dataset.bounds` still covers every published position. */
  view?: { bounds: Bounds; basis: string };
  /** Located records farther than this from `view.bounds` get a quality note and a report row. */
  outlierDistanceKm?: number;
};

export const sourceSettings: Partial<Record<DatasetId, SourceSettings>> = {
  washingtondc: {
    normalization: "2026-12-27 DDOT street trees. Preserve remote locations with a warning.",
    view: {
      bounds: [-77.14, 38.78, -76.9, 39.01],
      basis:
        "Washington street network including the District boundary. The source includes points in Maryland.",
    },
    outlierDistanceKm: 25,
  },
  belfast: {
    normalization:
      "2026-12-15: opening view on the council district; positions over 100 km outside it noted.",
    view: {
      bounds: [-6.0601801, 54.5305618, -5.8073559, 54.6649674],
      basis:
        "Bounding box of the Belfast City Council district boundary (OpenStreetMap relation 19414244, 'Belfast City District'), checked with Nominatim on 15 December 2026.",
    },
    outlierDistanceKm: 100,
  },
  bordeaux: {
    normalization:
      "2026-12-15: publisher statut mapped to status and sourceStatus at preparation (src/import-status.ts).",
  },
  geneva: {
    normalization:
      "2026-12-15: DATE_OBSERVATION outside 1900–2100 kept unknown with the source timestamp in a quality note.",
  },
};

/**
 * Amsterdam's opening view was published (release amsterdam-4385e89d7cd9ab11) before view
 * settings were recorded in evidence. Recording it now would change that release's identity,
 * so it stays here until Amsterdam's next acquisition moves it into `sourceSettings`.
 */
export const legacyViewBounds: Partial<Record<DatasetId, Bounds>> = {
  amsterdam: [4.7, 52.25, 5.1, 52.45],
};

/** Great-circle distance in km from a position to the nearest point of a bounding box. */
export function distanceToBoundsKm([w, s, e, n]: Bounds, [lon, lat]: [number, number]): number {
  const nearest = [Math.min(Math.max(lon, w), e), Math.min(Math.max(lat, s), n)] as const;
  const rad = Math.PI / 180;
  const dLat = (lat - nearest[1]) * rad;
  const dLon = (lon - nearest[0]) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat * rad) * Math.cos(nearest[1] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Settings as recorded in release evidence, or nothing for sources without settings. */
export function preparationEvidence(id: DatasetId): { preparation?: SourceSettings } {
  const settings = sourceSettings[id];
  return settings === undefined ? {} : { preparation: settings };
}
