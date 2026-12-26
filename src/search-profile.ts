import type { SearchRows } from "./suggest.ts";
import { fieldBits, forEachRecord } from "./suggest.ts";
import { normalizeText } from "./normalize-text.ts";
import type { SuggestionField, SuggestionStats } from "./suggest.ts";

/** How many records fill a searchable field, and one value from it that a visitor could type. */
export type FieldProfile = { records: number; example: string | null };
/** What text search can match in one release (issue #17). */
export type SearchProfile = Record<SuggestionField, FieldProfile>;

const letter = /\p{L}/u;
// "Acer platanoides", "Tilia x europaea", "PLATANUS X HISPANICA": a Latin name.
const binomial = /^(?:[A-Z][a-z]+(?: [a-z×][a-z.'-]*)+|[A-Z]{3,}(?: [A-Z×][A-Z.'-]*)+)$/u;
// A plain place name: no codes, composite labels ("Enfield · LB Enfield · Parks"), ALL CAPS or
// joined words ("ParkTree").
const placeName = /^\p{Lu}[\p{L}'’.-]*(?: [\p{L}'’.-]+)*$/u;
const joined = /\p{Ll}\p{Lu}/u;

/**
 * Whether a value can stand as an example. Placeholders such as "Indéterminé", "Falta" or
 * "Sorte nicht bekannt" are not Latin names whose genus other values share; codes and composite
 * labels are not plain place names. Tags are never shown as examples.
 */
function exampleShape(value: string, bit: number, genera: ReadonlyMap<string, number>): boolean {
  if (value.length < 3 || value.length > 28 || value.includes("\uFFFD") || !letter.test(value))
    return false;
  if (bit === fieldBits.species)
    return binomial.test(value) && (genera.get(value.split(" ")[0]?.toLowerCase() ?? "") ?? 0) > 1;
  return placeName.test(value) && value !== value.toUpperCase() && !joined.test(value);
}

function example(
  strings: readonly string[],
  stats: SuggestionStats,
  bit: number,
  genera: ReadonlyMap<string, number>,
): string | null {
  let best: string | null = null;
  let bestRank = -1;
  for (const [index, text] of strings.entries()) {
    const fields = stats.fields[index] ?? 0;
    const frequency = stats.spelling[index] ?? 0;
    if ((fields & bit) === 0 || frequency === 0) continue;
    const value = text.trim();
    if (!exampleShape(value, bit, genera)) continue;
    // Values used by one kind of field only first (a street that is also a species is ambiguous).
    const rank = frequency + (fields === bit ? 2 ** 40 : 0);
    if (rank > bestRank) {
      best = value;
      bestRank = rank;
    }
  }
  return best;
}

/** One pass over the rows and one over the dictionary; computed once per session. */
export function searchProfile(
  strings: readonly string[],
  rows: SearchRows,
  stats: SuggestionStats,
): SearchProfile {
  let tag = 0;
  let species = 0;
  let location = 0;
  forEachRecord(rows, (label, scientific, common, place) => {
    if (label >= 0) tag++;
    if (scientific >= 0 || common >= 0) species++;
    if (place >= 0) location++;
  });
  // How many species values share each first word: a real genus is shared, a placeholder is not.
  const genera = new Map<string, number>();
  for (const [index, text] of strings.entries()) {
    if (((stats.fields[index] ?? 0) & fieldBits.species) === 0) continue;
    const genus = text.trim().split(" ")[0]?.toLowerCase() ?? "";
    genera.set(genus, (genera.get(genus) ?? 0) + 1);
  }
  return {
    species: { records: species, example: example(strings, stats, fieldBits.species, genera) },
    location: { records: location, example: example(strings, stats, fieldBits.location, genera) },
    tag: { records: tag, example: null },
  };
}

const fieldWords: Record<SuggestionField, string> = {
  species: "species",
  location: "place names",
  tag: "tags",
};
/** A field filled for fewer records than this is not offered as a way to search. */
const minimumShare = 0.05;

function list(words: readonly string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words.at(-1) ?? ""}`;
}

/**
 * The help line under the search field: what this release can match, with up to two values
 * present in it, and no promise of address or landmark lookup. `avoid` holds values that would
 * read as something else, such as inventory names (typing one offers to switch inventory).
 */
export function searchHelp(
  profile: SearchProfile | null | undefined,
  city: string,
  total: number,
  avoid: ReadonlySet<string> = new Set(),
): string {
  const notPlaces = "Addresses and landmarks are not searched.";
  if (profile === null || profile === undefined)
    return `Search species, place names and tags recorded in ${city}. ${notPlaces}`;
  const fields = (["species", "location", "tag"] as const).filter(
    (field) => profile[field].records > 0 && profile[field].records >= total * minimumShare,
  );
  if (fields.length === 0) return `Search ${city} records by their source ID. ${notPlaces}`;
  const examples = fields
    .map((field) => profile[field].example)
    .filter((value): value is string => value !== null && !avoid.has(normalizeText(value)))
    .slice(0, 2)
    .map((value) => `“${value}”`);
  return `Search ${list(fields.map((field) => fieldWords[field]))} recorded in ${city}${
    examples.length === 0 ? "" : `, such as ${examples.join(" or ")}`
  }. ${notPlaces}`;
}
