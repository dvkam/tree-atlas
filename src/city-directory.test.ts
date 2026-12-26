import { describe, expect, it } from "vitest";
import { cityDirectory, cityShortcuts } from "./city-directory.ts";

describe("inventory discovery", () => {
  const directory = cityDirectory([
    { id: "copenhagen", city: "Copenhagen", country: "Denmark" },
    { id: "helsinki", city: "Helsinki", country: "Finland" },
    { id: "cologne", city: "Cologne", country: "Germany" },
    { id: "geneva", city: "Geneva", country: "Switzerland" },
    { id: "tokyo", city: "東京", country: "Japan" },
    { id: "sao", city: "São Paulo", country: "Brazil" },
  ]);
  it.each([
    ["København", "copenhagen"],
    ["KOBENHAVN", "copenhagen"],
    ["Koebenhavn, Danmark", "copenhagen"],
    ["Helsingfors", "helsinki"],
    ["Suomi Helsinki", "helsinki"],
    ["Köln", "cologne"],
    ["Koeln Deutschland", "cologne"],
    ["Gene\u0300ve", "geneva"],
    ["東京", "tokyo"],
    ["Sao Paulo", "sao"],
  ])("finds %s without renaming the release", (text, id) => {
    expect(cityShortcuts(directory, text)).toMatchObject({
      total: 1,
      matches: [{ dataset: { id } }],
    });
  });
  it("explains an alias but never creates a choice absent from the catalogue", () => {
    expect(cityShortcuts(directory, "Helsingfors").matches[0]?.label).toBe(
      "Helsinki (Helsingfors)",
    );
    expect(cityShortcuts(directory, "Wien")).toEqual({ total: 0, matches: [] });
    expect(cityShortcuts(directory, "  ")).toEqual({ total: 0, matches: [] });
  });
  it("sorts exact city, prefix, substring, then country with every result counted and browsable", () => {
    const large = cityDirectory([
      ...Array.from({ length: 1997 }, (_, i) => ({
        id: "city" + i,
        city: "Area " + i,
        country: "France",
      })),
      { id: "old", city: "Old France", country: "Canada" },
      { id: "town", city: "Francestown", country: "United States" },
      { id: "exact", city: "France", country: "Other" },
    ]);
    const results = cityShortcuts(large, "France");
    expect(results.total).toBe(2000);
    expect(results.matches.map((item) => item.dataset.id)).toEqual(["exact", "town", "old"]);
    expect(large.groups.get("France")).toHaveLength(1997);
    expect(large.countries).toEqual(["Canada", "France", "Other", "United States"]);
  });
  it("ranks the original script above an accent-folded namesake", () => {
    const places = cityDirectory([
      { id: "a", city: "カワ", country: "Japan" },
      { id: "b", city: "ガワ", country: "Japan" },
    ]);
    expect(cityShortcuts(places, "カワ").matches[0]?.dataset.id).toBe("a");
    expect(cityShortcuts(places, "ガワ").matches[0]?.dataset.id).toBe("b");
  });
  it("disambiguates namesakes within the same country", () => {
    const namesakes = cityDirectory([
      { id: "us-ca", city: "San José", country: "United States" },
      { id: "cr", city: "San José", country: "Costa Rica" },
      { id: "us-il", city: "San José", country: "United States" },
    ]);
    expect(cityShortcuts(namesakes, "San Jose").matches.map((item) => item.label)).toEqual([
      "San José",
      "San José (us-ca)",
      "San José (us-il)",
    ]);
    expect(cityShortcuts(namesakes, "San José, Costa Rica").total).toBe(1);
  });
});

describe("regional inventory shortcuts", () => {
  const d = cityDirectory([
    { id: "lacounty", city: "Los Angeles County (unincorporated)", country: "United States" },
    { id: "losangeles", city: "Los Angeles", country: "United States" },
    { id: "bratislava", city: "Bratislava", country: "Slovakia" },
    { id: "southdublin", city: "South Dublin County", country: "Ireland" },
    { id: "dunlaoghaire", city: "Dún Laoghaire-Rathdown", country: "Ireland" },
    { id: "buenosaires", city: "Buenos Aires (2017–18)", country: "Argentina" },
    { id: "sanfrancisco", city: "San Francisco", country: "United States" },
    { id: "cambridge", city: "Cambridge, MA", country: "United States" },
  ]);
  it.each([
    ["LA", ["losangeles", "lacounty"]],
    ["LA County", ["lacounty"]],
    ["City of Los Angeles", ["losangeles"]],
    ["Los Angeles", ["losangeles", "lacounty"]],
    ["Slovensko", ["bratislava"]],
    ["CABA", ["buenosaires"]],
    ["Cambridge MA", ["cambridge"]],
    ["SF", ["sanfrancisco"]],
    ["DLR", ["dunlaoghaire"]],
    ["SDCC", ["southdublin"]],
    ["Baile Átha Cliath Theas", ["southdublin"]],
    ["Dublin, Éire", ["dunlaoghaire", "southdublin"]],
  ] as const)("offers %s in the expected order", (q, expected) => {
    expect(
      cityShortcuts(d, q)
        .matches.map((v) => v.dataset.id)
        .slice(0, expected.length),
    ).toEqual(expected);
  });
});
