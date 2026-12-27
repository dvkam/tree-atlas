//! A compact column of normalized strings with a necessary-condition filter for substring searches.
//! Order is publisher order. The filter can only skip an entry lacking a byte of the query.
//! Both query and suggestion ranking still compare the original normalized text.

#[derive(Debug)]
pub struct Dictionary {
    text: String,
    offsets: Vec<usize>,
    masks: Vec<u64>,
}

fn mask(s: &str) -> u64 {
    // Fold non-ASCII bytes into the same 64 buckets. Collisions cost a text
    // comparison but cannot add matches. Keep lowercase a-z distinct from 0-9.
    s.bytes().fold(0, |bits, b| {
        let slot = if b.is_ascii_lowercase() {
            b - b'a'
        } else {
            b & 63
        };
        bits | (1 << slot)
    })
}

impl Dictionary {
    pub fn with_capacity(len: usize) -> Self {
        let mut offsets = Vec::with_capacity(len + 1);
        offsets.push(0);
        Self {
            text: String::new(),
            offsets,
            masks: Vec::with_capacity(len),
        }
    }

    pub fn push(&mut self, word: &str) {
        self.text.push_str(word);
        self.offsets.push(self.text.len());
        self.masks.push(mask(word));
    }

    pub fn bytes(&self) -> usize {
        self.text.capacity()
            + self.offsets.capacity() * size_of::<usize>()
            + self.masks.capacity() * size_of::<u64>()
    }

    pub fn len(&self) -> usize {
        self.masks.len()
    }
    pub fn is_empty(&self) -> bool {
        self.masks.is_empty()
    }

    pub fn word(&self, index: usize) -> &str {
        &self.text[self.offsets[index]..self.offsets[index + 1]]
    }

    pub fn candidates(&self, term: &str) -> impl Iterator<Item = (usize, &str)> {
        let needed = mask(term);
        self.masks
            .iter()
            .enumerate()
            .filter(move |(_, bits)| **bits & needed == needed)
            .map(|(i, _)| (i, self.word(i)))
    }
}

#[cfg(test)]
impl From<&[String]> for Dictionary {
    fn from(values: &[String]) -> Self {
        let mut out = Self::with_capacity(values.len());
        for v in values {
            out.push(v)
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn prefilter_preserves_substrings_order_and_duplicate_spellings() {
        let words = [
            "",
            "aa",
            "ab",
            "cab",
            "bca",
            "baaab",
            "ab",
            "123_456-7890",
            "école",
            "straße",
            "🔥",
            "공원",
            "クスノキ",
            "南海",
            "木棉王",
            "한",
        ]
        .map(String::from);
        let d = Dictionary::from(words.as_slice());
        for query in words.iter().map(|w| w.as_str()).chain([
            "123", "abca", "abb", "e🔥", "木棉", "王", "공", "🪵", "50", "aaab", "0é",
        ]) {
            let actual: Vec<_> = d
                .candidates(query)
                .filter(|(_, w)| w.contains(query))
                .collect();
            let expected: Vec<_> = words
                .iter()
                .map(|w| w.as_str())
                .enumerate()
                .filter(|(_, w)| w.contains(query))
                .collect();
            assert_eq!(actual, expected, "{query:?}");
        }
        assert_eq!(
            d.candidates("a").filter(|(_, w)| w.contains('a')).count(),
            7
        );
    }
}
