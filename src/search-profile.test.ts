import { describe, expect, it } from "vitest";
import type { IndexRow } from "./index-format.ts";
import { searchHelp, searchProfile } from "./search-profile.ts";
import type { SearchProfile } from "./search-profile.ts";
import { normalizeText } from "./normalize-text.ts";
import { suggestionStats } from "./suggest.ts";

const strings = [
  "Indéterminé", // 0: a placeholder, the commonest species value
  "Acer platanoides", // 1
  "Acer campestre", // 2
  "Sorte nicht bekannt", // 3: shaped like a Latin name, but no other value shares its first word
  "22., Rautenweg 83 MA48", // 4: the commonest place value, with codes
  "RUE SIMONE VEIL · Vénissieux", // 5: composite and capitals
  "Hauptallee", // 6: a plain place name
  "ParkTree", // 7: two joined words
  "1001", // 8: a tag
  "Linde", // 9: a species name that is also a place
];
function row(
  id: number,
  tag: number,
  scientific: number,
  common: number,
  location: number,
): IndexRow {
  return [String(id), null, null, tag, scientific, common, location, 0];
}
const rows: IndexRow[] = [
  ...Array.from({ length: 50 }, (_, i) => row(i, 8, 0, -1, 4)),
  ...Array.from({ length: 20 }, (_, i) => row(100 + i, 8, 1, -1, 5)),
  ...Array.from({ length: 10 }, (_, i) => row(200 + i, -1, 2, -1, 7)),
  ...Array.from({ length: 30 }, (_, i) => row(300 + i, -1, 3, 9, 9)),
  ...Array.from({ length: 5 }, (_, i) => row(400 + i, -1, -1, -1, 6)),
  row(500, -1, -1, -1, -1),
];
const profile = searchProfile(strings, rows, suggestionStats(strings.map(normalizeText), rows));

describe("search profile", () => {
  it("counts the records that fill each searchable field", () => {
    expect(profile.species.records).toBe(110);
    expect(profile.location.records).toBe(115);
    expect(profile.tag.records).toBe(70);
  });

  it("picks examples that are real values, not placeholders, codes or composite labels", () => {
    // More frequent: Indéterminé (placeholder), Sorte nicht bekannt (no shared genus).
    expect(profile.species.example).toBe("Acer platanoides");
    // More frequent: the coded and composite labels, ParkTree, and Linde (also a species).
    expect(profile.location.example).toBe("Hauptallee");
    expect(profile.tag.example).toBeNull();
  });

  it("offers no example when no value is shaped like one", () => {
    const only = ["22., Rautenweg 83 MA48", "ANTWERPEN"];
    const coded = [row(1, -1, -1, -1, 0), row(2, -1, -1, -1, 1)];
    const result = searchProfile(only, coded, suggestionStats(only.map(normalizeText), coded));
    expect(result.location).toEqual({ records: 2, example: null });
    expect(result.species).toEqual({ records: 0, example: null });
  });
});

describe("search help", () => {
  it("names what the release can match with values present in it", () => {
    expect(searchHelp(profile, "Vienna", 116)).toBe(
      "Search species, place names and tags recorded in Vienna, such as “Acer platanoides” or “Hauptallee”. Addresses and landmarks are not searched.",
    );
  });

  it("leaves out fields the release barely fills and values that name an inventory", () => {
    const porto: SearchProfile = {
      species: { records: 71_191, example: "Camellia japonica" },
      location: { records: 0, example: null },
      tag: { records: 900, example: null },
    };
    expect(searchHelp(porto, "Porto", 71_634)).toBe(
      "Search species recorded in Porto, such as “Camellia japonica”. Addresses and landmarks are not searched.",
    );
    const basel: SearchProfile = {
      species: { records: 10, example: "Tilia x euchlora" },
      location: { records: 10, example: "Basel" },
      tag: { records: 10, example: null },
    };
    expect(searchHelp(basel, "Basel", 10, new Set(["basel"]))).toBe(
      "Search species, place names and tags recorded in Basel, such as “Tilia x euchlora”. Addresses and landmarks are not searched.",
    );
  });

  it("never promises address or landmark lookup", () => {
    for (const value of [profile, null, undefined])
      expect(searchHelp(value, "Vienna", 116)).toMatch(
        /Addresses and landmarks are not searched\.$/u,
      );
  });
});
