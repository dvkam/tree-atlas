/**
 * Search normalisation shared by the index and the query. It must not depend on the browser
 * locale. `tests/fixtures/normalize-golden.json` is the language-neutral contract for other
 * implementations of the same rules.
 *
 * 1. NFKD splits accents and compatibility forms (ligatures, full-width letters, superscripts).
 * 2. Fold accents but preserve and recompose Japanese voicing marks (カ, ガ and パ differ).
 * 3. Unicode default lower case; `toLowerCase` ignores the locale, so `I` is never `ı`.
 * 4. Letters that NFKD does not decompose are folded to the Latin spelling a visitor types.
 * 5. Whitespace runs become one space; leading and trailing space is removed.
 *
 * The hybrid sign `×` folds to `x`, so "Tilia x europaea" and "Tilia × europaea" match each other.
 * U+FFFD and other symbols are kept, so a damaged source value is still found by its own text.
 */
const folds: Readonly<Record<string, string>> = {
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ø: "o",
  đ: "d",
  ð: "d",
  ł: "l",
  þ: "th",
  ħ: "h",
  ı: "i",
  ς: "σ",
  "×": "x",
  "‘": "'",
  "’": "'",
};
const foldPattern = new RegExp(`[${Object.keys(folds).join("")}]`, "gu");

export function normalizeText(text: string): string {
  // Printable ASCII needs no decomposition or folding; `^` and `` ` `` are its only diacritics.
  if (!/[^\x20-\x7e]/u.test(text))
    return text.replace(/[\^`]/gu, "").toLowerCase().replace(/ {2,}/gu, " ").trim();
  return text
    .normalize("NFKD")
    .replace(/(?![\u3099\u309a])\p{Diacritic}/gu, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(foldPattern, (letter) => folds[letter] ?? letter)
    .replace(/\s+/gu, " ")
    .trim();
}
