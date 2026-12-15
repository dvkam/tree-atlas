//! Search-text normalisation shared with the static engine.
//!
//! This must return exactly what `normalizeText` in `src/normalize-text.ts` returns, because the
//! server and the browser answer the same queries against the same releases. The shared,
//! language-neutral contract is `tests/fixtures/normalize-golden.json`; the tests below run every
//! case in it.
//!
//! 1. NFKD splits accents and compatibility forms (ligatures, full-width letters, superscripts).
//! 2. Characters with the Unicode Diacritic property are removed.
//! 3. Unicode default lower case, independent of any locale (`I` is never `ı`).
//! 4. Letters that NFKD does not decompose are folded with [`FOLDS`].
//! 5. Whitespace runs become one space; leading and trailing whitespace is removed.

use icu_properties::CodePointSetData;
use icu_properties::props::Diacritic;
use std::sync::LazyLock;
use unicode_normalization::UnicodeNormalization;

static DIACRITICS: LazyLock<CodePointSetData> =
    LazyLock::new(|| CodePointSetData::new::<Diacritic>().static_to_owned());

/// Version of the normalisation contract (`version` in the golden fixture). Stored in the
/// database at import: a database normalised under another version is refused.
pub const NORMALIZATION_VERSION: i32 = 1;

/// Letters folded after lower-casing, exactly the `folds` table of `src/normalize-text.ts`.
pub const FOLDS: &[(char, &str)] = &[
    ('ß', "ss"),
    ('æ', "ae"),
    ('œ', "oe"),
    ('ø', "o"),
    ('đ', "d"),
    ('ð', "d"),
    ('ł', "l"),
    ('þ', "th"),
    ('ħ', "h"),
    ('ı', "i"),
    ('ς', "σ"),
    ('×', "x"),
    ('\u{2018}', "'"),
    ('\u{2019}', "'"),
];

/// The ECMAScript `WhiteSpace` and `LineTerminator` sets (`\s` and `String.prototype.trim`).
pub fn is_ecmascript_whitespace(c: char) -> bool {
    matches!(
        c,
        '\u{0009}'
            | '\u{000A}'
            | '\u{000B}'
            | '\u{000C}'
            | '\u{000D}'
            | '\u{0020}'
            | '\u{00A0}'
            | '\u{1680}'
            | '\u{2000}'
            ..='\u{200A}'
                | '\u{2028}'
                | '\u{2029}'
                | '\u{202F}'
                | '\u{205F}'
                | '\u{3000}'
                | '\u{FEFF}'
    )
}

/// Collapses every run of ECMAScript whitespace into one space and trims both ends.
fn collapse_whitespace(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut pending_space = false;
    for c in text.chars() {
        if is_ecmascript_whitespace(c) {
            pending_space = !out.is_empty();
        } else {
            if pending_space {
                out.push(' ');
                pending_space = false;
            }
            out.push(c);
        }
    }
    out
}

/// Normalise text for substring search. See the module documentation for the contract.
pub fn normalize_text(input: &str) -> String {
    // Printable ASCII needs no decomposition or folding; `^` and `` ` `` are its only
    // diacritics. Same result as the general path, as in the JavaScript.
    if input.bytes().all(|b| (0x20..=0x7e).contains(&b)) {
        let kept: String = input
            .chars()
            .filter(|c| !matches!(c, '^' | '`'))
            .map(|c| c.to_ascii_lowercase())
            .collect();
        return collapse_whitespace(&kept);
    }
    let diacritics = DIACRITICS.as_borrowed();
    let stripped: String = input.nfkd().filter(|&c| !diacritics.contains(c)).collect();
    // `str::to_lowercase` applies Final_Sigma like JavaScript; the fold then maps ς to σ.
    let lowered = stripped.to_lowercase();
    let mut folded = String::with_capacity(lowered.len());
    for c in lowered.chars() {
        match FOLDS.iter().find(|(from, _)| *from == c) {
            Some((_, to)) => folded.push_str(to),
            None => folded.push(c),
        }
    }
    collapse_whitespace(&folded)
}

/// Number of UTF-16 code units, which is what JavaScript's `String.length` counts.
pub fn utf16_len(text: &str) -> usize {
    text.chars().map(char::len_utf16).sum()
}

/// Escape literal `%`, `_` and `\` for PostgreSQL `LIKE ... ESCAPE '\'` and wrap in `%`.
pub fn like_pattern(term: &str) -> String {
    let mut out = String::with_capacity(term.len() + 2);
    out.push('%');
    for ch in term.chars() {
        if matches!(ch, '\\' | '%' | '_') {
            out.push('\\');
        }
        out.push(ch);
    }
    out.push('%');
    out
}

/// Unit separator used between fields in `search_text` so trigram matches cannot span fields.
pub const FIELD_SEP: char = '\x1f';

pub fn normalize_opt(input: Option<&str>) -> Option<String> {
    input.map(normalize_text)
}

/// Join normalized searchable fields with `\x1f` so a single GIN trigram index covers all 5 fields.
pub fn build_search_text(
    id: &str,
    tag: Option<&str>,
    scientific: Option<&str>,
    common: Option<&str>,
    location: Option<&str>,
) -> String {
    let mut out = String::new();
    out.push_str(id);
    for field in [tag, scientific, common, location].into_iter().flatten() {
        if !field.is_empty() {
            out.push(FIELD_SEP);
            out.push_str(field);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    /// Results of `src/normalize-text.ts` on Node 26, beyond the golden fixture.
    const EXTRA_CASES: &[(&str, &str)] = &[
        ("  Acer  platanoides \u{00A0}\u{FEFF}", "acer platanoides"),
        ("Platanus × hispanica", "platanus x hispanica"),
        ("Gdańsk Łódź", "gdansk lodz"),
        ("i\u{0307}", "i"),
        ("ΟΔΟΣ ΑΣ", "οδοσ ασ"),
        ("ẞ", "ss"),
        ("Æble Œuvre", "aeble oeuvre"),
        ("ﬁ", "fi"),
        ("Ⅸ", "ix"),
        ("ǅ", "dz"),
        ("\u{FFFD}", "\u{FFFD}"),
        ("\u{0000}", "\u{0000}"),
        ("a\tb\nc", "a b c"),
        ("   ", ""),
        ("\u{212A}", "k"),
        ("\u{2126}", "ω"),
        ("Ħal", "hal"),
        ("Þór", "thor"),
        ("Đorđe", "dorde"),
        ("a^b`c", "abc"),
        ("ＡＢＣ", "abc"),
        ("x²", "x2"),
        ("Rue de l\u{2018}Église", "rue de l'eglise"),
    ];

    #[test]
    fn matches_extra_javascript_cases() {
        for (input, expected) in EXTRA_CASES {
            assert_eq!(normalize_text(input), *expected, "input {input:?}");
        }
    }

    /// The shared contract. Missing or changed in shape is a failure, never a skip.
    #[test]
    fn matches_the_shared_golden_fixture() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../tests/fixtures/normalize-golden.json");
        let bytes =
            std::fs::read(&path).unwrap_or_else(|e| panic!("{} is required: {e}", path.display()));
        let fixture: Value = serde_json::from_slice(&bytes).expect("golden fixture is JSON");
        assert_eq!(
            fixture["version"].as_i64(),
            Some(i64::from(NORMALIZATION_VERSION)),
            "the normalisation contract changed version; update normalize.rs and NORMALIZATION_VERSION"
        );
        let cases = fixture["cases"].as_array().expect("cases");
        assert!(cases.len() >= 20, "only {} golden cases", cases.len());
        for case in cases {
            let input = case["input"].as_str().expect("input");
            let expected = case["expected"].as_str().expect("expected");
            assert_eq!(
                normalize_text(input),
                expected,
                "{}: {input:?}",
                case["note"]
            );
        }
    }

    #[test]
    fn ascii_fast_path_equals_the_general_path() {
        for input in ["  Ab^C`d  e ", "x  y", "A_B%C\\d", " ", "Z"] {
            let diacritics = DIACRITICS.as_borrowed();
            let general: String = input.nfkd().filter(|&c| !diacritics.contains(c)).collect();
            assert_eq!(
                normalize_text(input),
                collapse_whitespace(&general.to_lowercase())
            );
        }
    }

    #[test]
    fn counts_utf16_units() {
        assert_eq!(utf16_len("a"), 1);
        assert_eq!(utf16_len("é"), 1);
        assert_eq!(utf16_len("𝔸"), 2);
    }

    #[test]
    fn escapes_like_metacharacters() {
        assert_eq!(like_pattern(r"50%_a\b"), r"%50\%\_a\\b%");
    }
}
