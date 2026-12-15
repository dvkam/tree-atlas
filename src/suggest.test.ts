import { describe, expect, it } from "vitest";
import type { IndexRow } from "./index-format.ts";
import { normalizeText } from "./normalize-text.ts";
import { matchTier, rankSuggestions, suggestionStats } from "./suggest.ts";

// Dictionary in London's source order: substring-first ranking used to return
// "Black Locust", "Crack-willow" and "Lilac" for "ac".
const strings = [
  "Black Locust",
  "Robinia pseudoacacia",
  "Crack-willow",
  "Lilac",
  "Acer campestre",
  "Acer",
  "False-acacia",
  "ACER",
  "Acer platanoides",
  "Mill Lane",
  "AC-17",
  "Sorbus thuringiaca",
  "Acacia",
];
function row(id: number, tag: number, scientific: number, common: number, location = 9): IndexRow {
  return [String(id), null, null, tag, scientific, common, location, 0];
}
const rows: IndexRow[] = [
  ...Array.from({ length: 40 }, (_, i) => row(i, -1, 8, -1)), // Acer platanoides x40
  ...Array.from({ length: 30 }, (_, i) => row(100 + i, -1, 4, -1)), // Acer campestre x30
  ...Array.from({ length: 5 }, (_, i) => row(200 + i, -1, 5, -1)), // Acer x5
  ...Array.from({ length: 3 }, (_, i) => row(300 + i, -1, 7, -1)), // ACER x3
  ...Array.from({ length: 50 }, (_, i) => row(400 + i, -1, 1, 0)), // Robinia / Black Locust x50
  ...Array.from({ length: 20 }, (_, i) => row(500 + i, -1, -1, 2)), // Crack-willow
  ...Array.from({ length: 2 }, (_, i) => row(600 + i, -1, -1, 3)), // Lilac
  ...Array.from({ length: 9 }, (_, i) => row(700 + i, -1, -1, 6)), // False-acacia
  row(800, 10, 11, -1), // tag AC-17, Sorbus thuringiaca
  row(801, -1, 12, -1), // Acacia
];
const stats = suggestionStats(strings.map(normalizeText), rows);
const suggest = (text: string) =>
  rankSuggestions(strings, strings.map(normalizeText), stats, normalizeText(text));

describe("suggestion ranking", () => {
  it("ranks exact and prefix matches before word starts and inner substrings", () => {
    expect(suggest("ac").map((item) => item.text)).toEqual([
      "Acer platanoides",
      "Acer campestre",
      "Acer",
      "AC-17",
      "Acacia",
      "False-acacia",
      "Black Locust",
      "Robinia pseudoacacia",
    ]);
  });

  it("puts an exact match first and offers case variants once, spelled as the commonest", () => {
    const values = suggest("acer");
    expect(values[0]).toEqual({ text: "Acer", field: "species" });
    expect(values.filter((item) => normalizeText(item.text) === "acer")).toHaveLength(1);
    expect(values.map((item) => item.text)).toEqual(["Acer", "Acer platanoides", "Acer campestre"]);
  });

  it("labels the kind of field a value comes from", () => {
    expect(suggest("mill")).toEqual([{ text: "Mill Lane", field: "location" }]);
    expect(suggest("ac-1")).toEqual([{ text: "AC-17", field: "tag" }]);
    expect(suggest("lilac")).toEqual([{ text: "Lilac", field: "species" }]);
  });

  it("returns at most eight values and nothing for one character", () => {
    expect(suggest("a")).toEqual([]);
    expect(suggest("a ")).toEqual([]);
    expect(suggest("c").length).toBe(0);
    expect(suggest("ca").length).toBeLessThanOrEqual(8);
    expect(suggest("zz")).toEqual([]);
  });

  it("uses the best occurrence when a value contains the term more than once", () => {
    expect(matchTier("black acer", "ac")).toBe(2);
    expect(matchTier("blackac", "ac")).toBe(3);
    expect(matchTier("acer", "ac")).toBe(1);
    expect(matchTier("ac", "ac")).toBe(0);
    expect(matchTier("x-ac", "ac")).toBe(2);
    expect(matchTier("oak", "ac")).toBe(-1);
  });

  it("counts a record once when it repeats a value across fields", () => {
    // "Oak Park" is used by 3 records, twice each (tag and location); "Oak Lane" by 4 records.
    const dictionary = ["Oak Park", "Oak Lane", "Quercus"];
    const repeated: IndexRow[] = [
      ...Array.from({ length: 3 }, (_, i) => row(i, 0, 2, -1, 0)),
      ...Array.from({ length: 4 }, (_, i) => row(10 + i, -1, 2, -1, 1)),
    ];
    const ranked = rankSuggestions(
      dictionary,
      dictionary.map(normalizeText),
      suggestionStats(dictionary.map(normalizeText), repeated),
      "oak",
    );
    expect(ranked).toEqual([
      { text: "Oak Lane", field: "location" },
      { text: "Oak Park", field: "location" },
    ]);
  });

  it("counts a record once when two spellings of one value appear in it", () => {
    // Every "Tilia" record also spells it "TILIA"; "Tilia cordata" has more records.
    const dictionary = ["TILIA", "Tilia", "Tilia cordata", "Linde"];
    const spelled: IndexRow[] = [
      ...Array.from({ length: 3 }, (_, i) => row(i, -1, 0, 1, -1)),
      row(3, -1, 1, 3, -1),
      ...Array.from({ length: 5 }, (_, i) => row(10 + i, -1, 2, 3, -1)),
    ];
    const counts = suggestionStats(dictionary.map(normalizeText), spelled);
    expect([...counts.records]).toEqual([4, 5, 6]);
    const ranked = rankSuggestions(dictionary, dictionary.map(normalizeText), counts, "tili");
    // Prefix tier for both; 5 records beat 4. "Tilia" is the most used spelling (4 references).
    expect(ranked.map((item) => item.text)).toEqual(["Tilia cordata", "Tilia"]);
    expect(
      rankSuggestions(dictionary, dictionary.map(normalizeText), counts, "tilia").map(
        (item) => item.text,
      ),
    ).toEqual(["Tilia", "Tilia cordata"]);
  });
});
