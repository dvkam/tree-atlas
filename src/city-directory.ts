import { normalizeText } from "./normalize-text.ts";

// Only the published catalogue supplies choices. These names help visitors find those inventories without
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
  ["camden", ["London Borough of Camden"]],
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
  ["lacounty", ["LA County", "Los Angeles County", "LA County unincorporated", "LA"]],
  ["liege", ["Luik", "Lüttich"]],
  ["lisbon", ["Lisboa"]],
  ["losangeles", ["LA", "LA City", "City of Los Angeles"]],
  ["losangelesosm", ["LA"]],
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

// Search terms only. Keep the catalogue's country or territory label for display and actions.
// Match either the familiar or the formal label across catalogue editions.
const countryNames = [
  ["Algeria", "Algérie", "الجزائر"],
  ["Austria", "Österreich", "Oesterreich"],
  ["Bangladesh", "বাংলাদেশ"],
  ["Belgium", "België", "Belgique", "Belgien"],
  ["Bolivia (Plurinational State of)", "Bolivia"],
  ["Brazil", "Brasil"],
  ["Brunei", "Brunei Darussalam"],
  ["Cabo Verde", "Cape Verde"],
  ["China", "中国", "中國", "中华人民共和国", "PRC"],
  ["Congo", "Republic of the Congo", "Congo-Brazzaville"],
  ["Côte d'Ivoire", "Côte d Ivoire", "Ivory Coast"],
  ["Czechia", "Česko", "Česká republika", "Czech Republic"],
  [
    "Dem. People's Republic of Korea",
    "Democratic People's Republic of Korea",
    "North Korea",
    "DPRK",
    "조선",
  ],
  ["Democratic Republic of the Congo", "DRC", "DR Congo", "Congo-Kinshasa", "RDC"],
  ["Denmark", "Danmark"],
  ["Egypt", "مصر"],
  ["Eswatini", "Swaziland"],
  ["Ethiopia", "ኢትዮጵያ"],
  ["Finland", "Suomi"],
  ["Georgia", "საქართველო"],
  ["Germany", "Deutschland"],
  ["Greece", "Ελλάδα"],
  ["Holy See", "Vatican City", "Vaticano"],
  ["Hong Kong", "香港"],
  ["Iceland", "Ísland"],
  ["India", "भारत", "ಭಾರತ", "இந்தியா", "భారతదేశం", "ভারত"],
  ["Iran (Islamic Republic of)", "Iran", "ایران"],
  ["Iraq", "العراق"],
  ["Ireland", "Éire"],
  ["Israel", "ישראל"],
  ["Italy", "Italia"],
  ["Japan", "日本", "Nihon", "Nippon"],
  ["Kazakhstan", "Қазақстан", "Казахстан"],
  ["Lao People's Democratic Republic", "Laos", "ລາວ"],
  ["Latvia", "Latvija"],
  ["Luxembourg", "Lëtzebuerg"],
  ["Macao", "Macau", "澳門", "澳门"],
  ["Morocco", "Maroc", "المغرب"],
  ["Myanmar", "Burma"],
  ["Nepal", "नेपाल"],
  ["Netherlands", "Nederland"],
  ["Norway", "Norge", "Noreg"],
  ["Pakistan", "پاکستان"],
  ["Philippines", "Pilipinas"],
  ["Poland", "Polska"],
  ["Republic of Moldova", "Moldova"],
  ["Russian Federation", "Russia", "Россия"],
  ["Saudi Arabia", "السعودية"],
  ["Slovakia", "Slovensko"],
  ["South Korea", "대한민국", "한국", "Korea", "Republic of Korea", "ROK"],
  ["Spain", "España"],
  ["State of Palestine", "Palestine", "Palestinian Territories", "فلسطين"],
  ["Sweden", "Sverige"],
  ["Switzerland", "Schweiz", "Suisse", "Svizzera"],
  ["Syrian Arab Republic", "Syria", "سوريا"],
  ["Taiwan", "臺灣", "台灣", "台湾"],
  ["Thailand", "ไทย", "ประเทศไทย"],
  ["Türkiye", "Turkey"],
  ["Ukraine", "Україна"],
  ["United Arab Emirates", "UAE", "الإمارات"],
  ["United Kingdom", "UK", "Britain"],
  ["United Republic of Tanzania", "Tanzania"],
  ["United States", "USA", "US", "United States of America"],
  ["Venezuela (Bolivarian Republic of)", "Venezuela"],
  ["Viet Nam", "Vietnam"],
];

// These folds are specific to place names. Never rewrite a tree query, URL or displayed name.
function placeKey(text: string) {
  return normalizeText(text)
    .replace(/[.'ʼʻ]/gu, "")
    .replace(/\bst /gu, "saint ")
    .replaceAll("&", " and ")
    .replace(/[\p{Pd}،、,\s]+/gu, " ")
    .trim();
}

const countryKeys = new Map<string, string[]>();
for (const names of countryNames) {
  const keys = names.map(placeKey).sort((a, b) => b.length - a.length);
  for (const key of keys) countryKeys.set(key, keys);
}

type Location = { id: string; city: string; country: string; aliases?: readonly string[] };
const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

/** The full browse list and the shortcuts share an order, including for namesakes. */
export function cityDirectory<T extends Location>(datasets: readonly T[]) {
  const ordered = datasets.toSorted(
    (a, b) =>
      collator.compare(a.city, b.city) ||
      collator.compare(a.country, b.country) ||
      a.id.localeCompare(b.id, "en"),
  );
  const terms = new Map<string, string[]>();
  const cities = ordered.map((dataset, index) => {
    const { id, city, country } = dataset;
    if (!terms.has(country)) {
      const key = placeKey(country);
      terms.set(country, countryKeys.get(key) ?? [key]);
    }
    const sameName = (other: T | undefined) => other?.city === city && other.country === country;
    const duplicate = sameName(ordered[index - 1]) || sameName(ordered[index + 1]);
    // Keep the coverage warning visible. "ma" should not match every mapped sample.
    const name = city.replace(
      / \((?:(?:nearby )?mapped sample|SeasonWatch|tree observation)\)$/u,
      "",
    );
    const aliases = [...new Set([name, ...(dataset.aliases ?? []), ...(cityNames.get(id) ?? [])])];
    return {
      dataset,
      countryTerms: terms.get(country) ?? [],
      label: duplicate ? city + " (" + id + ")" : city,
      aliases,
      fullTitle: city === name ? undefined : placeKey(city),
      spellings: aliases.map((s) => s.normalize("NFC").toLowerCase()),
      names: aliases.map(placeKey),
    };
  });
  const groups = Map.groupBy(cities, (item) => item.dataset.country);
  const countries = [...groups.keys()].sort(collator.compare);
  // Many group headings are hard to scan even before the list reaches 100 inventories.
  const split = countries.length > 20 || (cities.length > 100 && countries.length > 1);
  return { cities, groups, countries, terms, split };
}

export type CityDirectory<T extends Location> = ReturnType<typeof cityDirectory<T>>;

// A broad country query must leave room for actual trees and the raw submit choice.
export const cityShortcutLimit = 3;

function matchRank(
  { names, spellings, fullTitle }: CityDirectory<Location>["cities"][number],
  exact: string,
  term: string,
  words: string[],
  countries: string[],
) {
  // Accent folding can merge distinct names. Prefer exact spellings.
  if (spellings.includes(exact)) return 0;
  if (names.includes(term) || fullTitle === term) return 1;
  let substring = -1;
  for (let i = 0; i < names.length; i++) {
    const index = names[i]?.indexOf(term);
    if (index === 0) return i === 0 ? 2 : 3;
    if (index !== undefined && index > 0 && substring < 0) substring = i === 0 ? 4 : 6;
  }
  if (substring === 4) return 4;
  if (countries.includes(term)) return 5;
  if (substring === 6) return 6;
  // For a single unchanged word we just checked every city alias.
  for (const word of words) {
    if (word !== term && names.some((name) => name.includes(word))) continue;
    if (!countries.some((name) => name.includes(word))) return -1;
  }
  return 7;
}

// Keep the publisher's name. Accept an optional 市 (city) after a Han name.
function cityKey(term: string) {
  return term.replace(/(\p{Script=Han}{2})市$/u, "$1");
}

function qualifiedName(term: string, keys: string[], separator: string) {
  // Check the longest first, e.g. United States of America before United States.
  for (const key of keys) {
    // A name can start with its country, e.g. “Mexico City, Mexico”.
    if (term.endsWith(separator + key)) return cityKey(term.slice(0, -key.length).trim());
    if (term.startsWith(key + separator)) return cityKey(term.slice(key.length).trim());
  }
  return undefined;
}

export function cityShortcuts<T extends Location>(directory: CityDirectory<T>, text: string) {
  const exact = text.trim().normalize("NFC").toLowerCase();
  const term = placeKey(text);
  type Entry = CityDirectory<T>["cities"][number];
  const buckets: Entry[][] = [[], [], [], [], [], [], [], []];
  let total = 0;
  if (term.length < 2) return { total, matches: [] };

  // "北京，中国", "中国北京" and "Beijing, China" are all qualified city queries. Strip
  // a matching country only at a word boundary or beside an unspaced East Asian name.
  const namesByCountry = new Map<string, string>();
  let country: string | undefined;
  const joined = /[\p{Script=Han}\p{Script=Hangul}]/u.test(term);
  const cityTerm = joined ? cityKey(term) : term;
  for (const [label, keys] of directory.terms) {
    if (keys.includes(term)) country = label;
    else if (joined || term.includes(" ")) {
      const qualified = qualifiedName(term, keys, joined ? "" : " ");
      if (qualified) namesByCountry.set(label, qualified);
    }
  }

  const words = term.split(" ");
  const acronym = country !== undefined && /^[a-z]{2,3}$/u.test(term);
  // “Ísland” is an exact country spelling. Folding also finds “West Island” and
  // “Providence Rhode Island”, so give that country priority over partial cities.
  const foldedCountry = country !== undefined && normalizeText(exact) !== exact;
  for (const entry of directory.cities) {
    const label = entry.dataset.country;
    const qualified = namesByCountry.size ? namesByCountry.get(label) : undefined;
    // Keep US, UK and DRC useful even with hundreds of partial hits like "Australia".
    if (acronym && country !== label && !entry.names.includes(term)) continue;
    // A full country name should not leak into a longer one, e.g. Republic of the Congo
    // and Democratic Republic of the Congo. A single word like “Congo” may mean either.
    const otherCountry = country !== undefined && country !== label && words.length > 1;
    const rank =
      foldedCountry && country === label
        ? 1
        : matchRank(
            entry,
            exact,
            qualified && entry.fullTitle !== term && !entry.names.includes(term)
              ? qualified
              : cityTerm,
            words,
            otherCountry ? [] : entry.countryTerms,
          );
    const bucket = buckets[rank];
    if (bucket === undefined) continue;
    total++;
    if (bucket.length < cityShortcutLimit) bucket.push(entry);
  }

  const matches = buckets
    .flat()
    .slice(0, cityShortcutLimit)
    .map(({ dataset, label, names, aliases }) => {
      const city = namesByCountry.get(dataset.country) ?? cityTerm;
      const aliasIndex = names.findIndex((name) => name.includes(city));
      const alias = aliasIndex > 0 ? aliases[aliasIndex] : undefined;
      return { dataset, label: alias ? label + " (" + alias + ")" : label };
    });
  if (directory.split && country !== undefined) {
    const count = directory.groups.get(country)?.length ?? 0;
    if (count > matches.filter((item) => item.dataset.country === country).length)
      return { total, matches, browse: { country, count } };
  }
  return { total, matches };
}
