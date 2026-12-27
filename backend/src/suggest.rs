//! Suggestion ranking, identical to `rankSuggestions` in `src/suggest.ts`.
//!
//! A value is the set of dictionary strings with the same normalised text. Values containing the
//! normalised term are ranked by tier (exact, prefix, start of a later word, inside a word), then
//! by the number of records containing the value in any field (each record once), then by the
//! lowest dictionary index among its used spellings. A value is shown in its most used spelling
//! (ties: lowest index) and labelled species, location or tag. At most eight values.

use crate::dictionary::Dictionary;
use icu_properties::CodePointMapData;
use icu_properties::props::{GeneralCategory, GeneralCategoryGroup};
use serde::Serialize;

pub const MAX_SUGGESTIONS: usize = 8;
/// Field bits per dictionary string, as `suggestionStats` computes them.
pub const TAG: u8 = 1;
pub const SPECIES: u8 = 2;
pub const LOCATION: u8 = 4;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Suggestion {
    pub text: String,
    /// `species`, `location` or `tag`.
    pub field: &'static str,
}

/// Whether the UTF-16 code unit before a match is a letter or number (`/[\p{L}\p{N}]/u`). The
/// JavaScript looks at one code unit, so a character outside the BMP (a surrogate pair) never
/// counts as a word character.
fn word_unit(c: char) -> bool {
    if c.len_utf16() != 1 {
        return false;
    }
    let category = CodePointMapData::<GeneralCategory>::new().get(c);
    GeneralCategoryGroup::Letter.contains(category)
        || GeneralCategoryGroup::Number.contains(category)
}

/// `matchTier`: 0 exact, 1 prefix, 2 start of a later word, 3 inside a word; `None` if absent.
pub fn match_tier(value: &str, term: &str) -> Option<u8> {
    let mut at = value.find(term)?;
    if at == 0 {
        return Some(if value.len() == term.len() { 0 } else { 1 });
    }
    loop {
        let before = value[..at].chars().next_back().unwrap_or(' ');
        if !word_unit(before) {
            return Some(2);
        }
        // `indexOf(term, at + 1)`: occurrences may overlap.
        let next = at + value[at..].chars().next().map_or(1, char::len_utf8);
        match value[next..].find(term) {
            Some(offset) => at = next + offset,
            None => return Some(3),
        }
    }
}

struct Candidate {
    /// Dictionary index of the spelling shown.
    index: usize,
    tier: u8,
    records: u32,
    fields: u8,
    spelling: u32,
}

/// `rankSuggestions(strings, normalized, stats, term)` for an already normalised term.
/// `spelling_uses`, `fields` and `value_records` are per dictionary string, as stored by the
/// importer (`value_records` is the same for every spelling of a value).
pub fn rank(
    values: &[String],
    normalized: &Dictionary,
    spelling_uses: &[u32],
    fields: &[u8],
    value_records: &[u32],
    term: &str,
) -> Vec<Suggestion> {
    if crate::normalize::utf16_len(term) < 2 {
        return Vec::new();
    }
    // A normalized value has the same tier and record count for every spelling.
    // Once displaced, it can never re-enter: ties favor earlier dictionary entries.
    // Keep only the best eight and merge later spellings of those retained values.
    let mut candidates: Vec<Candidate> = Vec::with_capacity(MAX_SUGGESTIONS);
    for (index, text) in normalized.candidates(term) {
        let spelling = spelling_uses.get(index).copied().unwrap_or(0);
        if spelling == 0 {
            continue;
        }
        let Some(tier) = match_tier(text, term) else {
            continue;
        };
        let records = value_records.get(index).copied().unwrap_or(0);
        if candidates.len() == MAX_SUGGESTIONS {
            let last = &candidates[MAX_SUGGESTIONS - 1];
            if tier > last.tier || (tier == last.tier && records < last.records) {
                continue;
            }
        }
        let kinds = fields.get(index).copied().unwrap_or(0);
        if let Some(known) = candidates
            .iter_mut()
            .find(|c| normalized.word(c.index) == text)
        {
            if spelling > known.spelling {
                known.index = index;
                known.spelling = spelling;
            }
            known.fields |= kinds;
            continue;
        }
        let slot = candidates
            .partition_point(|c| c.tier < tier || (c.tier == tier && c.records >= records));
        if slot == MAX_SUGGESTIONS {
            continue;
        }
        if candidates.len() == MAX_SUGGESTIONS {
            candidates.pop();
        }
        candidates.insert(
            slot,
            Candidate {
                index,
                tier,
                records,
                fields: kinds,
                spelling,
            },
        );
    }
    candidates
        .into_iter()
        .map(|c| Suggestion {
            text: values.get(c.index).cloned().unwrap_or_default(),
            field: if c.fields & SPECIES != 0 {
                "species"
            } else if c.fields & LOCATION != 0 {
                "location"
            } else {
                "tag"
            },
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tiers_follow_the_javascript() {
        assert_eq!(match_tier("tilia", "tilia"), Some(0));
        assert_eq!(match_tier("tilia cordata", "tilia"), Some(1));
        assert_eq!(match_tier("x tilia", "tilia"), Some(2));
        assert_eq!(match_tier("platanus-acer", "acer"), Some(2));
        assert_eq!(match_tier("platanacer", "acer"), Some(3));
        assert_eq!(match_tier("aacer acer", "acer"), Some(2));
        assert_eq!(match_tier("2acer", "acer"), Some(3));
        assert_eq!(
            match_tier("𝔸acer", "acer"),
            Some(2),
            "a surrogate pair is not a word unit"
        );
        assert_eq!(match_tier("oak", "elm"), None);
    }

    #[test]
    fn ranks_by_records_then_first_spelling_and_shows_the_most_used_spelling() {
        let values: Vec<String> = [
            "Oak road", "oak", "Red oak", "OAK", "Cloaking", "Oakwood", "Oak",
        ]
        .map(String::from)
        .to_vec();
        let normalized: Vec<String> = [
            "oak road", "oak", "red oak", "oak", "cloaking", "oakwood", "oak",
        ]
        .map(String::from)
        .to_vec();
        // Per spelling: field references and kinds; per value: records (same for every spelling).
        let uses = [5, 2, 9, 3, 1, 5, 0];
        let fields = [LOCATION, SPECIES, SPECIES, TAG, TAG, LOCATION, SPECIES];
        let records = [4, 3, 9, 3, 1, 5, 3];
        let ranked = rank(
            &values,
            &Dictionary::from(normalized.as_slice()),
            &uses,
            &fields,
            &records,
            "oak",
        );
        let texts: Vec<&str> = ranked.iter().map(|s| s.text.as_str()).collect();
        // "oak" exact (shown as "OAK", its most used spelling; the unused "Oak" is ignored), then
        // prefixes by records: "Oakwood" (5) before "Oak road" (4), then "Red oak" (word start),
        // then "Cloaking" (inside a word).
        assert_eq!(texts, ["OAK", "Oakwood", "Oak road", "Red oak", "Cloaking"]);
        assert_eq!(ranked[0].field, "species");
        assert_eq!(ranked[2].field, "location");
        assert_eq!(ranked[4].field, "tag");
        assert!(
            rank(
                &values,
                &Dictionary::from(normalized.as_slice()),
                &uses,
                &fields,
                &records,
                "o"
            )
            .is_empty()
        );
    }

    #[test]
    fn ties_go_to_the_lowest_index_of_any_used_spelling() {
        let values: Vec<String> = ["Ab two", "Ab one", "AB TWO"].map(String::from).to_vec();
        let normalized: Vec<String> = ["ab two", "ab one", "ab two"].map(String::from).to_vec();
        let ranked = rank(
            &values,
            &Dictionary::from(normalized.as_slice()),
            &[1, 4, 6],
            &[TAG; 3],
            &[7, 7, 7],
            "ab",
        );
        let texts: Vec<&str> = ranked.iter().map(|s| s.text.as_str()).collect();
        assert_eq!(texts, ["AB TWO", "Ab one"]);
    }

    #[test]
    fn late_spellings_merge_at_the_cutoff_without_reinstating_evicted_values() {
        let values = [
            "oak a", "oak b", "oak c", "oak d", "oak e", "oak f", "oak g", "oak h", "oak i", "oak",
            "OAK G", "OAK H", "OAK I", "OAK G ",
        ]
        .map(String::from);
        let normalized = values.clone().map(|s| s.trim().to_lowercase());
        let mut uses = [1; 14];
        uses[10..].fill(12);
        let mut fields = [TAG; 14];
        fields[13] = SPECIES;
        let result = rank(
            &values,
            &Dictionary::from(normalized.as_slice()),
            &uses,
            &fields,
            &[1; 14],
            "oak",
        );
        assert_eq!(
            result.iter().map(|s| s.text.as_str()).collect::<Vec<_>>(),
            [
                "oak", "oak a", "oak b", "oak c", "oak d", "oak e", "oak f", "OAK G"
            ]
        );
        assert_eq!(result[7].field, "species");
    }
}
