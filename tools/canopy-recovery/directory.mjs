// Prototype reconstruction. Supply src/normalize-text.ts's normalizeText.
// All matching is local. Only supplied inventory objects can become results.
export function makeDirectory(places, countryAliases, normalizeText) {
  function placeKey(text) {
    return normalizeText(text)
      .replace(/[.'ʼʻ]/gu, "")
      .replace(/\bst /gu, "saint ")
      .replaceAll("&", " and ")
      .replace(/[\p{Pd}،、,\s]+/gu, " ")
      .trim();
  }
  const exact = (s) => s.normalize("NFC").toLowerCase().trim();
  const trimCity = (s) => s.replace(/(\p{Script=Han}{2})市$/u, "$1");
  const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });
  const compare = (a, b) => collator.compare(a.city, b.city)
    || collator.compare(a.country, b.country) || collator.compare(a.id, b.id);
  const groups = new Map();
  const ids = new Set();
  const entries = [...places].sort(compare).map((place) => {
    if (!place.id || ids.has(place.id) || !place.city || !place.country)
      throw new Error("Missing or repeated place");
    ids.add(place.id);
    const country = place.country;
    if (!groups.has(country)) {
      const keys = [country, ...(countryAliases.get(country) ?? [])].map(placeKey);
      groups.set(country, {
        keys: [...new Set(keys)].filter(Boolean).sort((a, b) => b.length - a.length),
        places: [],
      });
    }
    groups.get(country).places.push(place);
    const name = place.city.replace(/ \((?:nearby mapped sample|mapped sample|SeasonWatch)\)$/u, "");
    const aliases = [...new Set([name, ...(place.aliases ?? [])])].filter(Boolean);
    return {
      place, full: placeKey(place.city),
      spellings: [place.city, ...aliases].map(exact),
      names: aliases.map(placeKey).filter(Boolean),
    };
  });
  const split = groups.size > 20 || (entries.length > 100 && groups.size > 1);

  function find(text) {
    const term = placeKey(text);
    if (!term) return { total: 0, matches: [] };
    const exactCountries = new Set();
    const qualified = new Map();
    const tight = /[\p{Script=Han}\p{Script=Hangul}]/u.test(term);
    for (const [label, { keys }] of groups) {
      if (keys.includes(term)) exactCountries.add(label);
      for (const key of keys) {
        const separator = tight ? "" : " ";
        let rest = "";
        if (term.startsWith(key + separator)) rest = term.slice(key.length).trim();
        else if (term.endsWith(separator + key)) rest = term.slice(0, -key.length).trim();
        if (rest) {
          qualified.set(label, trimCity(rest));
          break;
        }
      }
    }
    const literal = exact(text);
    const protectCountry = exactCountries.size > 0 && (/^[a-z]{2,3}$/u.test(term)
      || term.includes(" ") || normalizeText(literal) !== literal);
    const buckets = Array.from({ length: 8 }, () => []);
    let total = 0;
    for (const { place, names, spellings, full } of entries) {
      const country = place.country;
      const isCountry = exactCountries.has(country);
      const direct = trimCity(term);
      const literalMatch = spellings.includes(literal);
      const matchesName = names.includes(direct) || full === direct;
      // Preserve whole names such as Mexico City even when Mexico is a country key.
      const q = exactCountries.size ? direct : qualified.get(country) ?? direct;
      let rank = -1;
      if (literalMatch) rank = 0;
      else if (matchesName || full === q || names.includes(q)) rank = 1;
      else if (protectCountry && !isCountry) continue;
      else if (isCountry && normalizeText(literal) !== literal) rank = 1;
      else if (names[0]?.startsWith(q)) rank = 2;
      else if (names.some((n) => n.startsWith(q))) rank = 3;
      else if (names[0]?.includes(q)) rank = 4;
      else if (isCountry) rank = 5;
      else if (names.some((n) => n.includes(q))) rank = 6;
      else if (q.split(" ").every((w) => names.some((n) => n.includes(w))
        || groups.get(country).keys.some((n) => n === w))) rank = 7;
      if (rank < 0) continue;
      total++;
      if (buckets[rank].length < 3) buckets[rank].push(place);
    }
    const matches = buckets.flat().slice(0, 3);
    const result = { total, matches };
    if (split && exactCountries.size === 1) {
      const country = [...exactCountries][0];
      const count = groups.get(country).places.length;
      if (count > matches.filter((p) => p.country === country).length)
        return { ...result, browse: { country, count } };
    }
    return result;
  }
  return { find, groups, split };
}
