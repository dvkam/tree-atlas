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

describe("world catalogue", () => {
  const directory = cityDirectory([
    { id: "xian", city: "Xi'an (mapped sample)", country: "China", aliases: ["Xi’an", "西安"] },
    { id: "xianyang", city: "Xianyang (mapped sample)", country: "China", aliases: ["咸阳"] },
    { id: "kyiv", city: "Kyiv (mapped sample)", country: "Ukraine", aliases: ["Київ", "Kiev"] },
    { id: "cairo", city: "Cairo", country: "Egypt", aliases: ["القاهرة"] },
    { id: "hyderabad", city: "Hyderabad (2024 survey)", country: "India" },
    { id: "hydpk", city: "Hyderabad (mapped sample)", country: "Pakistan" },
    { id: "bengaluru", city: "Bengaluru (SeasonWatch)", country: "India" },
    { id: "brazzaville", city: "Brazzaville", country: "Republic of the Congo" },
    { id: "kinshasa", city: "Kinshasa", country: "Democratic Republic of the Congo" },
    { id: "abidjan", city: "Abidjan", country: "Côte d’Ivoire" },
    { id: "ankara", city: "Ankara", country: "Türkiye" },
    { id: "abu", city: "Abu Dhabi", country: "United Arab Emirates" },
    { id: "atlanta", city: "Atlanta", country: "United States" },
    { id: "canberra", city: "Canberra", country: "Australia" },
    { id: "hanoi", city: "Hanoi", country: "Vietnam", aliases: ["Hà Nội"] },
    { id: "moscow", city: "Moscow", country: "Russia", aliases: ["Москва"] },
    { id: "seoul", city: "Seoul (street sites)", country: "South Korea" },
    { id: "pyongyang", city: "Pyongyang", country: "North Korea", aliases: ["평양"] },
  ]);
  it.each([
    ["Xi’an", "xian"],
    ["Xian", "xian"],
    ["Xi'an (mapped sample), China", "xian"],
    ["西安，中国", "xian"],
    ["中國西安", "xian"],
    ["中国西安市", "xian"],
    ["西安市中国", "xian"],
    ["咸阳中国", "xianyang"],
    ["Україна Київ", "kyiv"],
    ["Kiev", "kyiv"],
    ["القاهرة، مصر", "cairo"],
    ["پاکستان Hyderabad", "hydpk"],
    ["Hyderabad, भारत", "hyderabad"],
    ["ಬೆಂಗಳೂರು", "bengaluru"],
    ["DR Congo", "kinshasa"],
    ["Congo-Brazzaville", "brazzaville"],
    ["Ivory Coast", "abidjan"],
    ["Cote d'Ivoire", "abidjan"],
    ["Turkey", "ankara"],
    ["U.A.E.", "abu"],
    ["Viet Nam Hà Nội", "hanoi"],
    ["РоссИя, Москва", "moscow"],
    ["대한민국서울", "seoul"],
    ["DPRK", "pyongyang"],
    ["United States of America, Atlanta", "atlanta"],
  ])("finds %s while preserving release identity", (query, expected) => {
    expect(cityShortcuts(directory, query).matches[0]?.dataset.id).toBe(expected);
  });

  it("distinguishes coverage qualifiers from place names", () => {
    const city = "Bern (nearby mapped sample)";
    const places = cityDirectory([
      { id: "bernosm", city, country: "Switzerland", aliases: ["Bern"] },
    ]);
    for (const term of ["nearby", "sample", "map"]) {
      expect(cityShortcuts(places, term).total).toBe(0);
    }
    for (const term of ["Bern", city, "Bern Switzerland"]) {
      expect(cityShortcuts(places, term).matches[0]?.label).toBe(city);
    }
  });

  it("explains the typed alias and keeps sample labels on shortcuts", () => {
    expect(cityShortcuts(directory, "中国西安").matches[0]?.label).toBe(
      "Xi'an (mapped sample) (西安)",
    );
    expect(cityShortcuts(directory, "Bangalore").matches[0]?.label).toBe(
      "Bengaluru (SeasonWatch) (Bangalore)",
    );
    expect(cityShortcuts(directory, "mapped").total).toBe(0);
    expect(cityShortcuts(directory, "SeasonWatch").total).toBe(0);
    expect(cityShortcuts(directory, "U.S.").total).toBe(1);
    expect(cityShortcuts(directory, "Republic of the Congo").total).toBe(1);
    expect(cityShortcuts(directory, "Congo").total).toBe(2);
    expect(cityShortcuts(directory, "Hyderabad").total).toBe(2);
  });

  it("keeps local country and area terms useful beside unrelated world names", () => {
    const d = cityDirectory([
      { id: "west", city: "West Island (mapped sample)", country: "Cocos (Keeling) Islands" },
      { id: "reykjavik", city: "Reykjavík notable trees", country: "Iceland" },
      { id: "providence", city: "Providence, RI", country: "United States" },
      { id: "lagos", city: "Lagos", country: "Nigeria" },
      { id: "lapaz", city: "La Paz", country: "Bolivia" },
      { id: "ladorada", city: "La Dorada", country: "Colombia" },
      { id: "lacounty", city: "Los Angeles County (unincorporated)", country: "United States" },
      { id: "losangelesosm", city: "Los Angeles (mapped sample)", country: "United States" },
    ]);
    expect(cityShortcuts(d, "Ísland").matches.map((m) => m.dataset.id)).toEqual([
      "reykjavik",
      "west",
      "providence",
    ]);
    expect(
      cityShortcuts(d, "LA")
        .matches.slice(0, 2)
        .map((m) => m.dataset.id),
    ).toEqual(["losangelesosm", "lacounty"]);
  });

  it("ranks a qualified name ahead of similar longer names", () => {
    const d = cityDirectory(
      ["Changzhou", "Hangzhou", "Zhangzhou"].map((city) => ({
        id: city.toLowerCase(),
        city: city + " (mapped sample)",
        country: "China",
      })),
    );
    expect(cityShortcuts(d, "China Hangzhou").matches[0]?.dataset.id).toBe("hangzhou");
    expect(cityShortcuts(d, "Hangzhou, China").matches[0]?.dataset.id).toBe("hangzhou");
  });

  it("keeps country totals separate from a matching city in another territory", () => {
    const d = cityDirectory([
      { id: "martinique", city: "Fort-de-France", country: "Martinique" },
      ...Array.from({ length: 111 }, (_, i) => ({
        id: "city" + i,
        city: "City " + i + " (mapped sample)",
        country: "France",
      })),
    ]);
    const result = cityShortcuts(d, "France");
    expect(result.total).toBe(112);
    expect(result.browse).toEqual({ country: "France", count: 111 });
    expect(result.matches.map((item) => item.dataset.id)).toEqual(["martinique", "city0", "city1"]);
    expect(cityShortcuts(d, "Fran").browse).toBeUndefined();
    expect(cityShortcuts(d, "MartiniQue").browse).toBeUndefined();
    expect(cityShortcuts(d, "China").browse).toBeUndefined();
    expect(cityShortcuts(d, "City 110").matches[0]?.dataset.id).toBe("city110");
  });
});

it("keeps country prefixes in copied city labels and accepts a trailing country", () => {
  const mexico = { id: "mex", city: "Mexico City (nearby mapped sample)", country: "Mexico" };
  const singapore = { id: "sg", city: "Singapore (nearby mapped sample)", country: "Singapore" };
  const directory = cityDirectory([mexico, singapore]);
  for (const entry of [mexico, singapore]) {
    const name = entry.city.split(" (")[0];
    for (const q of [entry.city, entry.city + ", " + entry.country, name + ", " + entry.country]) {
      expect(cityShortcuts(directory, q).matches[0]?.dataset).toBe(entry);
    }
  }
  expect(cityShortcuts(directory, "nearby").total).toBe(0);
});

it("offers the borough below the London-wide inventory", () => {
  const directory = cityDirectory([
    { id: "london", city: "London", country: "United Kingdom" },
    { id: "camden", city: "Camden", country: "United Kingdom" },
  ]);
  expect(cityShortcuts(directory, "London").matches.map((m) => m.dataset.id)).toEqual([
    "london",
    "camden",
  ]);
});
