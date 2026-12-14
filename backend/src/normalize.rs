use icu_properties::CodePointSetData;
use icu_properties::props::Diacritic;
use std::sync::LazyLock;
use unicode_normalization::UnicodeNormalization;

static DIACRITICS: LazyLock<CodePointSetData> =
    LazyLock::new(|| CodePointSetData::new::<Diacritic>().static_to_owned());

/// Unit separator used between fields in `search_text` so trigram matches cannot span fields.
pub const FIELD_SEP: char = '\x1f';

/// Exact ECMAScript `String.prototype.trim()` whitespace set.
fn is_ecmascript_whitespace(c: char) -> bool {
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

/// Locale-independent Unicode NFD + `\p{Diacritic}` removal + root lowercase + ECMAScript trim.
/// Matches `text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim()`.
pub fn normalize_text(input: &str) -> String {
    let diacritics = DIACRITICS.as_borrowed();
    let stripped: String = input
        .nfd()
        .filter(|&c| !diacritics.contains(c))
        .flat_map(char::to_lowercase)
        .collect();
    stripped.trim_matches(is_ecmascript_whitespace).to_owned()
}

pub fn normalize_opt(input: Option<&str>) -> Option<String> {
    input.map(normalize_text)
}

/// Escape literal `%`, `_`, and `\` for PostgreSQL `LIKE ... ESCAPE '\'`.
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

/// Join normalized searchable fields with `\x1f` so a single GIN trigram index covers all 5 fields.
pub fn build_search_text(
    id: &str,
    tag: Option<&str>,
    scientific: Option<&str>,
    common: Option<&str>,
    location: Option<&str>,
) -> String {
    let mut out = String::with_capacity(
        id.len()
            + tag.map_or(0, str::len)
            + scientific.map_or(0, str::len)
            + common.map_or(0, str::len)
            + location.map_or(0, str::len)
            + 4,
    );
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

    #[test]
    fn normalizes_turkish_and_diacritics_locale_independently() {
        assert_eq!(normalize_text("TILIA"), "tilia");
        assert_eq!(normalize_text("Tilia"), "tilia");
        assert_eq!(normalize_text("Zürich"), "zurich");
        assert_eq!(
            normalize_text("  Acer  platanoides \u{00A0}\u{FEFF}"),
            "acer  platanoides"
        );
        assert_eq!(
            normalize_text("Platanus × hispanica"),
            "platanus × hispanica"
        );
        assert_eq!(normalize_text("Gdańsk Łódź"), "gdansk łodz");
    }

    #[test]
    fn escapes_like_metacharacters() {
        assert_eq!(like_pattern(r"50%_a\b"), r"%50\%\_a\\b%");
    }

    #[test]
    fn search_text_uses_unit_separator() {
        let joined = build_search_text("123", Some("t1"), Some("acer"), None, Some("ring"));
        assert_eq!(joined, "123\x1ft1\x1facer\x1fring");
    }
}
