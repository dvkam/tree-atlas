import type { InventoryColumns } from "./index-codec.ts";
import type { IndexRow } from "./index-format.ts";

export type SuggestionField = "species" | "location" | "tag";
export type Suggestion = { text: string; field: SuggestionField };

const TAG = 1;
const SPECIES = 2;
const LOCATION = 4;
/** The bit each kind of field sets in `SuggestionStats.fields`. */
export const fieldBits = { tag: TAG, species: SPECIES, location: LOCATION } as const;
export const maxSuggestions = 8;

/**
 * Per dictionary string: its value (strings that normalise to the same text share one), how many
 * field references use this spelling, and which kinds of field use it. Per value: how many records
 * contain it in any field, each record counted once.
 */
export type SuggestionStats = {
  value: Int32Array;
  spelling: Uint32Array;
  fields: Uint8Array;
  records: Uint32Array;
};

export type SearchRows = readonly IndexRow[] | InventoryColumns;
export function forEachRecord(
  rows: SearchRows,
  visit: (tag: number, scientific: number, common: number, location: number) => void,
) {
  if ("ids" in rows) {
    for (let i = 0; i < rows.ids.length; i++)
      visit(
        rows.tag[i] ?? -1,
        rows.scientific[i] ?? -1,
        rows.common[i] ?? -1,
        rows.location[i] ?? -1,
      );
  } else {
    for (const row of rows) visit(row[3], row[4], row[5], row[6]);
  }
}

export function suggestionStats(normalized: readonly string[], rows: SearchRows): SuggestionStats {
  const value = new Int32Array(normalized.length);
  const ids = new Map<string, number>();
  for (const [index, text] of normalized.entries()) {
    let id = ids.get(text);
    if (id === undefined) {
      id = ids.size;
      ids.set(text, id);
    }
    value[index] = id;
  }
  const spelling = new Uint32Array(normalized.length);
  const fields = new Uint8Array(normalized.length);
  const records = new Uint32Array(ids.size);
  // Count each normalized value once per record without allocating per-field pairs.
  const seen = new Uint32Array(ids.size);
  let record = 0;
  function add(reference: number, field: number) {
    if (reference < 0) return;
    spelling[reference] = (spelling[reference] ?? 0) + 1;
    fields[reference] = (fields[reference] ?? 0) | field;
    const id = value[reference];
    if (id === undefined || seen[id] === record) return;
    seen[id] = record;
    records[id] = (records[id] ?? 0) + 1;
  }
  forEachRecord(rows, (tag, scientific, common, location) => {
    record++;
    add(tag, TAG);
    add(scientific, SPECIES);
    add(common, SPECIES);
    add(location, LOCATION);
  });
  return { value, spelling, fields, records };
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
  /** Dictionary index of the spelling shown. */
  index: number;
  /** Lowest dictionary index of any spelling of the value; the stable tie-break. */
  first: number;
  tier: number;
  records: number;
  fields: number;
  spelling: number;
};
function before(a: Candidate, b: Candidate): boolean {
  if (a.tier !== b.tier) return a.tier < b.tier;
  if (a.records !== b.records) return a.records > b.records;
  return a.first < b.first;
}

/**
 * Rank recorded values for a normalised term.
 * 1. Tier: exact, prefix, start of a later word, inside a word (best occurrence).
 * 2. Records containing the value in any field, each record counted once.
 * 3. Lowest dictionary index of the value's spellings.
 * A value is offered once, spelled as its most used spelling (ties: lowest index). Its field is
 * species if any spelling is a scientific or common name, else location, else tag.
 * One pass over the dictionary; returns at most eight values.
 */
export function rankSuggestions(
  strings: readonly string[],
  normalized: readonly string[],
  stats: SuggestionStats,
  term: string,
): Suggestion[] {
  if (term.length < 2) return [];
  const values = new Map<number, Candidate>();
  for (let index = 0; index < normalized.length; index++) {
    const text = normalized[index];
    const id = stats.value[index];
    if (text === undefined || id === undefined) continue;
    const spelling = stats.spelling[index] ?? 0;
    if (spelling === 0) continue;
    const fields = stats.fields[index] ?? 0;
    const known = values.get(id);
    if (known !== undefined) {
      if (spelling > known.spelling) {
        known.index = index;
        known.spelling = spelling;
      }
      known.fields |= fields;
      continue;
    }
    const tier = matchTier(text, term);
    if (tier < 0) continue;
    values.set(id, {
      index,
      first: index,
      tier,
      records: stats.records[id] ?? 0,
      fields,
      spelling,
    });
  }
  const top: Candidate[] = [];
  for (const candidate of values.values()) {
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
