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
  bordeaux: {
    normalization:
      "2026-12-15: publisher statut mapped to status and sourceStatus at preparation (src/import-status.ts).",
  },
  geneva: {
    normalization:
      "2026-12-15: DATE_OBSERVATION outside 1900–2100 kept unknown with the source timestamp in a quality note.",
  },
};

/** Settings as recorded in release evidence, or nothing for sources without settings. */
export function preparationEvidence(id: DatasetId): { preparation?: SourceSettings } {
  const settings = sourceSettings[id];
  return settings === undefined ? {} : { preparation: settings };
}
