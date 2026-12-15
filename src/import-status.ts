import type { Tree } from "./domain.ts";

/** A normalised status plus the publisher's verbatim value and notes explaining any gap. */
export type StatusMapping = Pick<Tree, "status"> & { sourceStatus?: string; notes: string[] };

function text(value: unknown): string | null {
  return (typeof value === "string" || typeof value === "number") && String(value).trim() !== ""
    ? String(value).trim()
    : null;
}

/**
 * Bordeaux Métropole `statut` (data dictionary: VIVANT, MORT, SOUCHE, PROJET).
 * A stump means the tree is gone; a dead tree may still stand, so it is never called removed.
 * The atlas enum has no value for dead or planned trees: those stay unknown and keep the
 * publisher value in `sourceStatus`. A living status that contradicts a recorded
 * disappearance date is not resolved by guessing.
 */
export function bordeauxStatus(p: Record<string, unknown>): StatusMapping {
  const raw = text(p["statut"]);
  const disappeared = text(p["date_disparition"]);
  const cause = text(p["cause_disparition"]);
  const causeNote = cause === null ? "" : ` Disappearance cause: ${cause}.`;
  if (raw === null) return { status: "unknown", notes: ["Publisher status (statut) is empty."] };
  switch (raw) {
    case "VIVANT":
      return disappeared === null
        ? { status: "existing", sourceStatus: raw, notes: [] }
        : {
            status: "unknown",
            sourceStatus: raw,
            notes: [
              `Publisher status VIVANT (living) conflicts with the recorded disappearance date ${disappeared}; status is left unknown.${causeNote}`,
            ],
          };
    case "SOUCHE":
      return {
        status: "removed",
        sourceStatus: raw,
        notes: [
          `Publisher status SOUCHE: only a stump remains, so the tree is removed.${causeNote}`,
        ],
      };
    case "MORT":
      return {
        status: "unknown",
        sourceStatus: raw,
        notes: [
          `Publisher status MORT: dead tree, possibly still standing. It is not recorded as removed; the atlas status has no value for dead trees.${causeNote}`,
        ],
      };
    case "PROJET":
      return {
        status: "unknown",
        sourceStatus: raw,
        notes: ["Publisher status PROJET: planned planting; no planted tree is recorded yet."],
      };
    default:
      return {
        status: "unknown",
        sourceStatus: raw,
        notes: [
          `Publisher status ${raw} is not in the published data dictionary; status left unknown.`,
        ],
      };
  }
}

type Normalised = Omit<Tree, "dataset" | "position">;

/**
 * Prepare-time adapters for sources whose normalised `atlas` was baked in at download time.
 * They re-derive fields from the stored publisher properties, so a mapping fix needs no
 * re-download. Each adapter must be idempotent and its source must carry a normalization
 * revision in `scripts/source-settings.ts`, so prepared releases are rebuilt when it changes.
 */
export const preparedAdapters: Partial<
  Record<Tree["dataset"], (atlas: Normalised, properties: Record<string, unknown>) => Normalised>
> = {
  bordeaux(atlas, properties) {
    const { status, sourceStatus, notes } = bordeauxStatus(properties);
    const rest = { ...atlas };
    delete rest.sourceStatus;
    delete rest.qualityNotes;
    const qualityNotes = [...new Set([...(atlas.qualityNotes ?? []), ...notes])];
    return {
      ...rest,
      status,
      ...(sourceStatus === undefined ? {} : { sourceStatus }),
      ...(atlas.qualityNotes !== undefined || qualityNotes.length > 0 ? { qualityNotes } : {}),
    };
  },
};
