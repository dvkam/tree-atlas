import { normalizeText } from "./normalize-text.ts";

// Only the manifest supplies choices. These names help visitors find those inventories without
// changing their labels, IDs, release metadata or the publisher's record-level search index.
const cityNames = new Map([
  ["antwerp", ["Antwerpen", "Anvers"]],
  ["basel", ["Bâle", "Basilea"]],
  ["beijing", ["北京", "北京市", "Běijīng", "Peking"]],
  ["bengaluru", ["Bengaluru", "Bangalore", "ಬೆಂಗಳೂರು"]],
  ["bern", ["Berne"]],
  ["bloomington", ["Bloomington", "Bloomington Indiana"]],
  ["bogota", ["Bogotá D.C.", "Árbol patrimonial o de interés público"]],
  ["brussels", ["Bruxelles", "Brussel"]],
  ["buenosaires", ["CABA", "Ciudad Autónoma de Buenos Aires"]],
  ["cambridge", ["Cambridge MA", "Cambridge Massachusetts"]],
  ["chennai", ["Chennai", "Madras", "சென்னை"]],
  ["cologne", ["Köln", "Koeln"]],
  ["copenhagen", ["Copenhagen", "København", "Koebenhavn"]],
  ["dunlaoghaire", ["Dublin", "County Dublin", "Dún Laoghaire-Ráth an Dúin", "DLR", "DL-R"]],
  ["florence", ["Firenze"]],
  ["geneva", ["Genève", "Genf", "Ginevra"]],
  ["ghent", ["Gent", "Gand"]],
  ["guangzhou", ["广州", "广州市", "廣州", "廣州市", "Guǎngzhōu", "Canton"]],
  ["hachioji", ["Hachiōji", "Hachioji", "八王子", "八王子市", "はちおうじ"]],
  ["helsinki", ["Helsinki", "Helsingfors"]],
  ["hyderabad", ["Hyderabad", "హైదరాబాద్", "حیدرآباد", "हैदराबाद"]],
  ["lacounty", ["LA County", "Los Angeles County", "LA County unincorporated"]],
  ["liege", ["Luik", "Lüttich"]],
  ["lisbon", ["Lisboa"]],
  ["losangeles", ["LA", "LA City", "City of Los Angeles"]],
  ["luxembourgnational", ["Lëtzebuerg"]],
  ["machida", ["Machida", "町田", "町田市", "まちだ"]],
  ["milan", ["Milano"]],
  ["mumbai", ["Mumbai", "Bombay", "मुंबई", "मुम्बई"]],
  ["namur", ["Namen"]],
  ["nyc", ["NYC", "New York"]],
  ["prague", ["Praha", "Prag", "Památné stromy"]],
  ["providence", ["Providence", "Providence Rhode Island"]],
  ["pune", ["Pune", "Poona", "पुणे"]],
  ["quebec", ["Québec", "Ville de Québec"]],
  ["repentigny", ["Ville de Repentigny"]],
  ["reykjavik", ["Reykjavík", "Merk tré í Reykjavík"]],
  ["riga", ["Rīga"]],
  ["saguenay", ["Ville de Saguenay", "Chicoutimi", "Jonquière", "La Baie"]],
  ["sanfrancisco", ["SF"]],
  ["seoul", ["Seoul", "서울", "서울특별시"]],
  [
    "southdublin",
    ["Dublin", "County Dublin", "Baile Átha Cliath Theas", "Contae Átha Cliath Theas", "SDCC"],
  ],
  ["taipei", ["Taipei", "臺北", "台北", "臺北市", "台北市"]],
  ["taoyuan", ["Taoyuan", "桃園", "桃園市", "桃园", "桃园市"]],
  ["tokyo", ["東京", "東京都", "Tōkyō", "Tokio"]],
  ["turin", ["Torino"]],
  ["vienna", ["Wien"]],
  ["warsaw", ["Warszawa"]],
  ["wuhan", ["Wuhan", "武汉", "武汉市", "武漢", "武漢市", "Wǔhàn"]],
  ["zurich", ["Zuerich"]],
]);
const countryNames = new Map([
  ["Austria", ["Österreich", "Oesterreich"]],
  ["Belgium", ["België", "Belgique", "Belgien"]],
  ["China", ["中国", "中國"]],
  ["Czechia", ["Česko", "Česká republika", "Czech Republic"]],
  ["Denmark", ["Danmark"]],
  ["Finland", ["Suomi"]],
  ["Germany", ["Deutschland"]],
  ["Iceland", ["Ísland"]],
  ["India", ["भारत", "ಭಾರತ", "இந்தியா", "భారతదేశం"]],
  ["Ireland", ["Éire"]],
  ["Italy", ["Italia"]],
  ["Japan", ["日本", "Nihon", "Nippon"]],
  ["Latvia", ["Latvija"]],
  ["Luxembourg", ["Lëtzebuerg"]],
  ["Netherlands", ["Nederland"]],
  ["Poland", ["Polska"]],
  ["Slovakia", ["Slovensko"]],
  ["South Korea", ["대한민국", "한국", "Korea", "Republic of Korea"]],
  ["Spain", ["España"]],
  ["Switzerland", ["Schweiz", "Suisse", "Svizzera"]],
  ["Taiwan", ["臺灣", "台灣", "台湾"]],
  ["United Kingdom", ["UK"]],
  ["United States", ["USA", "US", "United States of America"]],
]);

type Location = { id: string; city: string; country: string };
const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

/** The full browse list and the shortcuts share an order, including for namesakes. */
export function cityDirectory<T extends Location>(datasets: readonly T[]) {
  const ordered = datasets.toSorted(
    (a, b) =>
      collator.compare(a.city, b.city) ||
      collator.compare(a.country, b.country) ||
      a.id.localeCompare(b.id, "en"),
  );
  const cities = ordered.map((dataset, index) => {
    const { id, city, country } = dataset;
    const sameName = (other: T | undefined) => other?.city === city && other.country === country;
    const duplicate = sameName(ordered[index - 1]) || sameName(ordered[index + 1]);
    const spellings = [city, ...(cityNames.get(id) ?? [])];
    return {
      dataset,
      label: duplicate ? city + " (" + id + ")" : city,
      spellings: spellings.map((name) => name.normalize("NFC").toLowerCase()),
      names: spellings.map(normalizeText),
      countries: [country, ...(countryNames.get(country) ?? [])].map(normalizeText),
    };
  });
  const groups = Map.groupBy(cities, (item) => item.dataset.country);
  const countries = [...groups.keys()].sort(collator.compare);
  return { cities, groups, countries };
}

export type CityDirectory<T extends Location> = ReturnType<typeof cityDirectory<T>>;

// A broad country query must leave room for actual trees and the raw submit choice.
export const cityShortcutLimit = 3;

function matchRank(
  { names, spellings, countries }: CityDirectory<Location>["cities"][number],
  exact: string,
  term: string,
  words: string[],
) {
  // Accent folding can merge distinct names (e.g. an accented city name). Prefer exact spellings.
  if (spellings.includes(exact)) return 0;
  if (names.includes(term)) return 1;
  if (names.some((name) => name.startsWith(term))) return 2;
  if (names[0]?.includes(term)) return 3;
  // "Ísland" exactly names Iceland. After folding, it also occurs in the
  // longer alias "Providence Rhode Island". Keep both in the right order.
  if (countries.includes(term)) return 4;
  if (names.some((name) => name.includes(term))) return 5;
  if (
    words.every(
      (word) =>
        names.some((name) => name.includes(word)) || countries.some((name) => name.includes(word)),
    )
  )
    return 6;
  return -1;
}

export function cityShortcuts<T extends Location>(directory: CityDirectory<T>, text: string) {
  const exact = text.trim().normalize("NFC").toLowerCase();
  const term = normalizeText(text.replaceAll(",", " "));
  type Entry = CityDirectory<T>["cities"][number];
  const buckets: Entry[][] = [[], [], [], [], [], [], []];
  let total = 0;
  if (term.length >= 2) {
    const words = term.split(" ");
    for (const entry of directory.cities) {
      const bucket = buckets[matchRank(entry, exact, term, words)];
      if (bucket === undefined) continue;
      total++;
      if (bucket.length < cityShortcutLimit) bucket.push(entry);
    }
  }
  const matches = buckets
    .flat()
    .slice(0, cityShortcutLimit)
    .map(({ dataset, label, names }) => {
      const aliasIndex = names.findIndex((name) => name.includes(term));
      const alias = cityNames.get(dataset.id)?.[aliasIndex - 1];
      return { dataset, label: alias ? label + " (" + alias + ")" : label };
    });
  return { total, matches };
}
