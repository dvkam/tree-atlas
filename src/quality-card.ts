import * as z from "zod/mini";
import type { Dataset } from "./domain.ts";
import { dimensions } from "./measurement-quality.ts";

const count = z.int().check(z.nonnegative());
const bucket = z.object({ usable: count, unknown: count, suspect: count });
const cardSchema = z.object({
  release: z.string(),
  sha256: z.string(),
  records: count,
  located: count,
  species: count,
  tag: count,
  location: count,
  observed: count,
  invalidDates: count,
  first: z.nullable(z.iso.date()),
  last: z.nullable(z.iso.date()),
  existing: count,
  removed: count,
  publisherOnly: count,
  unknown: count,
  height: bucket,
  crown: bucket,
  circumference: bucket,
});
export type QualityCard = z.infer<typeof cardSchema>;

export function qualityCard(raw: unknown, dataset: Dataset): QualityCard {
  const card = z.parse(cardSchema, raw);
  const total = dataset.count;
  if (
    card.release !== dataset.release ||
    card.sha256 !== dataset.sha256 ||
    card.records !== total ||
    card.located !== (dataset.locatedCount ?? total) ||
    Math.max(card.species, card.tag, card.location, card.observed + card.invalidDates) > total ||
    card.existing + card.removed + card.publisherOnly + card.unknown !== total ||
    (card.observed === 0
      ? card.first !== null || card.last !== null
      : card.first === null ||
        card.last === null ||
        card.first > card.last ||
        card.last > dataset.fetchedAt.slice(0, 10)) ||
    dimensions.some((key) => card[key].usable + card[key].unknown + card[key].suspect !== total)
  )
    throw new Error("Quality totals do not match this release.");
  return card;
}
