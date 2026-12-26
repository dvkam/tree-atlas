//! `JSON.stringify` as JavaScript writes it, for values parsed with key order preserved.
//!
//! The release preparation step derives each release ID from a SHA-256 over
//! `JSON.stringify` of the provenance entry and of every record. Re-serialising the parsed records
//! byte for byte the same way lets the importer recompute that hash and prove that what it stores
//! is exactly what was published, including every coordinate digit.

use serde_json::{Number, Value};
use std::fmt::Write;

/// Serialise `value` exactly as JavaScript's `JSON.stringify(value)` does.
pub fn stringify(value: &Value) -> String {
    let mut out = String::new();
    write_value(value, &mut out);
    out
}

fn write_value(value: &Value, out: &mut String) {
    match value {
        Value::Null => out.push_str("null"),
        Value::Bool(true) => out.push_str("true"),
        Value::Bool(false) => out.push_str("false"),
        Value::Number(number) => write_number(number, out),
        Value::String(text) => write_string(text, out),
        Value::Array(items) => {
            out.push('[');
            for (i, item) in items.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                write_value(item, out);
            }
            out.push(']');
        }
        Value::Object(map) => {
            out.push('{');
            for (i, (key, item)) in map.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                write_string(key, out);
                out.push(':');
                write_value(item, out);
            }
            out.push('}');
        }
    }
}

fn write_number(number: &Number, out: &mut String) {
    if let Some(v) = number.as_u64() {
        // JavaScript numbers are float64; integers above 2^53 would already have been rounded.
        write_f64(v as f64, out);
    } else if let Some(v) = number.as_i64() {
        write_f64(v as f64, out);
    } else if let Some(v) = number.as_f64() {
        write_f64(v, out);
    } else {
        out.push_str("null");
    }
}

/// ECMAScript `Number::toString(x)` for finite `x` (radix 10).
pub fn write_f64(x: f64, out: &mut String) {
    if !x.is_finite() {
        // JSON.stringify writes null for NaN and infinities.
        out.push_str("null");
        return;
    }
    if x == 0.0 {
        out.push('0');
        return;
    }
    if x < 0.0 {
        out.push('-');
    }
    // Two shortest representations can be equally close. ECMAScript breaks
    // such ties toward an even last digit, unlike Rust's LowerExp formatter.
    // Use the same shortest-digit implementation as serde_json, then apply
    // JavaScript's fixed/scientific cutoffs and integer spelling.
    let mut buffer = zmij::Buffer::new();
    let formatted = buffer.format_finite(x.abs());
    let Some((mantissa, exponent)) = formatted.split_once('e') else {
        out.push_str(formatted.strip_suffix(".0").unwrap_or(formatted));
        return;
    };
    let digits: String = mantissa.chars().filter(|c| *c != '.').collect();
    let exponent: i32 = exponent.parse().unwrap_or(0);
    let k = digits.len() as i32;
    let n = exponent + 1;
    if k <= n && n <= 21 {
        out.push_str(&digits);
        for _ in 0..(n - k) {
            out.push('0');
        }
    } else if 0 < n && n <= 21 {
        out.push_str(&digits[..n as usize]);
        out.push('.');
        out.push_str(&digits[n as usize..]);
    } else if -6 < n && n <= 0 {
        out.push_str("0.");
        for _ in 0..(-n) {
            out.push('0');
        }
        out.push_str(&digits);
    } else {
        let e = n - 1;
        out.push_str(&digits[..1]);
        if k > 1 {
            out.push('.');
            out.push_str(&digits[1..]);
        }
        out.push('e');
        out.push(if e < 0 { '-' } else { '+' });
        let _ = write!(out, "{}", e.abs());
    }
}

fn write_string(text: &str, out: &mut String) {
    out.push('"');
    for c in text.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\u{0008}' => out.push_str("\\b"),
            '\u{000C}' => out.push_str("\\f"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                let _ = write!(out, "\\u{:04x}", c as u32);
            }
            c => out.push(c),
        }
    }
    out.push('"');
}

#[cfg(test)]
mod tests {
    use super::*;

    fn num(x: f64) -> String {
        let mut s = String::new();
        write_f64(x, &mut s);
        s
    }

    #[test]
    fn formats_numbers_like_javascript() {
        // Expected strings come from Node 26 `String(x)`.
        assert_eq!(num(41.171260593805364), "41.171260593805364");
        assert_eq!(num(-8.642120796209921), "-8.642120796209921");
        assert_eq!(num(100.0), "100");
        assert_eq!(num(0.1), "0.1");
        assert_eq!(num(1.5e-7), "1.5e-7");
        assert_eq!(num(0.000001), "0.000001");
        assert_eq!(num(1e21), "1e+21");
        assert_eq!(num(1.25e21), "1.25e+21");
        assert_eq!(num(123456789012345680000.0), "123456789012345680000");
        assert_eq!(num(-0.0), "0");
        assert_eq!(num(5e-324), "5e-324");
        assert_eq!(num(2023.0), "2023");
    }

    #[test]
    fn bratislava_heights_round_trip_with_even_last_digits() {
        // Original packed bytes. Rounding the last digit up changes a release ID.
        let original =
            "[19.360000610351562,17.860000610351562,23.860000610351562,-19.360000610351562]";
        let parsed: Value = serde_json::from_str(original).unwrap();
        assert_eq!(stringify(&parsed), original);
        assert_eq!(num(1.234567890123456e-6), "0.000001234567890123456");
        assert_eq!(num(1e16), "10000000000000000");
        assert_eq!(num(1e20), "100000000000000000000");
        assert_eq!(num(f64::MAX), "1.7976931348623157e+308");
    }

    #[test]
    fn keeps_parsed_key_order_and_escapes_like_javascript() {
        let value: Value =
            serde_json::from_str(r#"{"z":1,"a":[null,true,"q\"\\\u0001\n é"],"m":12.5}"#).unwrap();
        assert_eq!(
            stringify(&value),
            "{\"z\":1,\"a\":[null,true,\"q\\\"\\\\\\u0001\\n\u{2028}é\"],\"m\":12.5}"
        );
    }

    #[test]
    fn parses_and_writes_the_regression_coordinate_exactly() {
        let value: Value = serde_json::from_str("[-8.642120796209921,41.171260593805364]").unwrap();
        assert_eq!(
            value[1].as_f64().unwrap().to_bits(),
            41.171260593805364f64.to_bits()
        );
        assert_eq!(stringify(&value), "[-8.642120796209921,41.171260593805364]");
    }
}
