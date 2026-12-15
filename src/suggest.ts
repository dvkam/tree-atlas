import type { IndexRow } from "./index-format.ts";

export type SuggestionField = "species" | "location" | "tag";
export type Suggestion = { text: string; field: SuggestionField };

const TAG = 1;
const SPECIES = 2;
const LOCATION = 4;
export const maxSuggestions = 8;

/** Per dictionary string: how many record fields use it and which kinds of field. */
export type SuggestionStats = { frequency: Uint32Array; fields: Uint8Array };

export function suggestionStats(stringCount: number, rows: readonly IndexRow[]): SuggestionStats {
  const frequency = new Uint32Array(stringCount);
  const fields = new Uint8Array(stringCount);
  for (const row of rows) {
    const references: readonly [number, number][] = [
      [row[3], TAG],
      [row[4], SPECIES],
      [row[5], SPECIES],
      [row[6], LOCATION],
    ];
    for (const [reference, field] of references) {
      if (reference < 0) continue;
      frequency[reference] = (frequency[reference] ?? 0) + 1;
      fields[reference] = (fields[reference] ?? 0) | field;
    }
  }
  return { frequency, fields };
}

const wordCharacter = /[\p{L}\p{N}]/u;
/** 0 exact, 1 prefix, 2 start of a later word, 3 inside a word; -1 when absent. */
export function matchTier(value: string, term: string): number {
  let at = value.indexOf(term);
  if (at < 0) return -1;
  if (at === 0) return value.length === term.length ? 0 : 1;
  while (at >= 0) {
    if (!wordCharacter.test(value[at - 1] ?? "")) return 2;
    at = value.indexOf(term, at + 1);
  }
  return 3;
}

type Candidate = {
  index: number;
  tier: number;
  frequency: number;
  fields: number;
  variant: number;
};
function before(a: Candidate, b: Candidate): boolean {
  if (a.tier !== b.tier) return a.tier < b.tier;
  if (a.frequency !== b.frequency) return a.frequency > b.frequency;
  return a.index < b.index;
}

/**
 * Rank recorded values for a normalised term: exact, prefix, word start, then inside a word;
 * within a tier, values used by more records first, then dictionary order. Values that
 * normalise to the same text are offered once, spelled as their most frequent variant.
 * One pass over the dictionary; returns at most eight values.
 */
export function rankSuggestions(
  strings: readonly string[],
  normalized: readonly string[],
  stats: SuggestionStats,
  term: string,
): Suggestion[] {
  if (term.length < 2) return [];
  const variants = new Map<string, Candidate>();
  for (let index = 0; index < normalized.length; index++) {
    const value = normalized[index];
    if (value === undefined) continue;
    const tier = matchTier(value, term);
    if (tier < 0) continue;
    const frequency = stats.frequency[index] ?? 0;
    if (frequency === 0) continue;
    const fields = stats.fields[index] ?? 0;
    const known = variants.get(value);
    if (known === undefined)
      variants.set(value, { index, tier, frequency, fields, variant: frequency });
    else {
      if (frequency > known.variant) {
        known.index = index;
        known.variant = frequency;
      }
      known.frequency += frequency;
      known.fields |= fields;
    }
  }
  const top: Candidate[] = [];
  for (const candidate of variants.values()) {
    if (top.length === maxSuggestions && !before(candidate, top[maxSuggestions - 1] ?? candidate))
      continue;
    let at = top.length;
    while (at > 0 && before(candidate, top[at - 1] ?? candidate)) at--;
    top.splice(at, 0, candidate);
    if (top.length > maxSuggestions) top.pop();
  }
  return top.map((candidate) => ({
    text: strings[candidate.index] ?? "",
    field:
      (candidate.fields & SPECIES) !== 0
        ? "species"
        : (candidate.fields & LOCATION) !== 0
          ? "location"
          : "tag",
  }));
}
