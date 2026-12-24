use regex::Regex;
use serde_json::Value;
use std::sync::OnceLock;

fn has_meaningful_char(s: &str) -> bool {
    s.chars().any(|c| c.is_alphanumeric())
}

fn collapse_repeated_phrases(value: &str, max_unit_len: usize) -> String {
    let mut chars: Vec<char> = value.chars().collect();

    for unit_len in 2..=max_unit_len {
        let mut output: Vec<char> = Vec::with_capacity(chars.len());
        let mut cursor = 0;

        while cursor < chars.len() {
            if cursor + unit_len * 4 > chars.len() {
                output.extend_from_slice(&chars[cursor..]);
                break;
            }

            let unit = &chars[cursor..cursor + unit_len];
            let unit_text: String = unit.iter().collect();
            if !has_meaningful_char(&unit_text) || unit.contains(&'\n') {
                output.push(chars[cursor]);
                cursor += 1;
                continue;
            }

            let mut repeats = 1;
            while cursor + unit_len * (repeats + 1) <= chars.len()
                && &chars[cursor + unit_len * repeats..cursor + unit_len * (repeats + 1)] == unit
            {
                repeats += 1;
            }

            if repeats >= 4 {
                output.extend_from_slice(unit);
                cursor += unit_len * repeats;
                continue;
            }

            output.push(chars[cursor]);
            cursor += 1;
        }

        chars = output;
    }

    chars.into_iter().collect()
}

fn is_punct_for_collapse(c: char) -> bool {
    matches!(
        c,
        '，' | '。' | '！' | '？' | '、' | '；' | '：' | ',' | '.' | '!' | '?' | ';' | ':'
    )
}

/// Removes characteristic ASR degeneration where a single character, word, or
/// phrase loops >= 4 times. Natural 2–3x speech repetitions are preserved.
pub fn clean_transcript_repetition(value: &str) -> String {
    let without_replacement = value.replace('\u{FFFD}', "");
    let phrase_cleaned = collapse_repeated_phrases(&without_replacement, 80);

    // Collapse 4+ identical non-whitespace, non-punctuation chars down to 2,
    // and collapse 2+ identical punctuation chars down to 1.
    let mut collapsed = String::with_capacity(phrase_cleaned.len());
    let chars: Vec<char> = phrase_cleaned.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        let mut run = 1;
        while i + run < chars.len() && chars[i + run] == c {
            run += 1;
        }
        if is_punct_for_collapse(c) {
            collapsed.push(c);
        } else if !c.is_whitespace() && run >= 4 {
            collapsed.push(c);
            collapsed.push(c);
        } else {
            for _ in 0..run {
                collapsed.push(c);
            }
        }
        i += run;
    }

    static RE_SPACES: OnceLock<Regex> = OnceLock::new();
    static RE_LINE_SPACES: OnceLock<Regex> = OnceLock::new();
    static RE_NEWLINES: OnceLock<Regex> = OnceLock::new();

    let re_spaces = RE_SPACES.get_or_init(|| Regex::new(r"[ \t]{2,}").unwrap());
    let re_line_spaces = RE_LINE_SPACES.get_or_init(|| Regex::new(r"[ \t]*\n[ \t]*").unwrap());
    let re_newlines = RE_NEWLINES.get_or_init(|| Regex::new(r"\n{4,}").unwrap());

    let s = re_spaces.replace_all(&collapsed, " ");
    let s = re_line_spaces.replace_all(&s, "\n");
    let s = re_newlines.replace_all(&s, "\n\n\n");
    s.trim().to_string()
}

/// Joins segmented ASR results while removing exact suffix/prefix overlap (8..=800 chars).
pub fn merge_transcript_segments(segments: &[String]) -> String {
    let cleaned: Vec<String> = segments
        .iter()
        .map(|s| clean_transcript_repetition(s))
        .filter(|s| !s.is_empty())
        .collect();

    let mut merged = String::new();
    for segment in cleaned {
        if merged.is_empty() {
            merged = segment;
            continue;
        }
        let seg_chars: Vec<char> = segment.chars().collect();
        let merged_chars: Vec<char> = merged.chars().collect();

        if seg_chars.len() >= 16 && merged.ends_with(&segment) {
            continue;
        }

        let max_overlap = 800.min(merged_chars.len()).min(seg_chars.len());
        let mut overlap = 0;
        for len in (8..=max_overlap).rev() {
            if merged_chars[merged_chars.len() - len..] == seg_chars[..len] {
                overlap = len;
                break;
            }
        }

        let remainder: String = seg_chars[overlap..].iter().collect();
        let remainder = remainder.trim_start();
        if !remainder.is_empty() {
            merged = format!("{}\n\n{}", merged.trim_end(), remainder);
        }
    }

    clean_transcript_repetition(&merged)
}

/// Extracts transcript text from common OpenAI / NKUST iAI response JSON shapes.
pub fn extract_transcript(payload: &Value) -> String {
    match payload {
        Value::String(s) => s.trim().to_string(),
        Value::Object(map) => {
            if let Some(Value::String(text)) = map.get("text") {
                return text.trim().to_string();
            }
            if let Some(Value::String(text)) = map.get("transcript") {
                return text.trim().to_string();
            }
            if let Some(data) = map.get("data") {
                let nested = extract_transcript(data);
                if !nested.is_empty() {
                    return nested;
                }
            }
            if let Some(Value::Array(segments)) = map.get("segments") {
                let joined: Vec<&str> = segments
                    .iter()
                    .filter_map(|seg| seg.get("text").and_then(|t| t.as_str()))
                    .filter(|s| !s.is_empty())
                    .collect();
                return joined.join("\n").trim().to_string();
            }
            String::new()
        }
        _ => String::new(),
    }
}

/// Redacts Bearer tokens and `sk-...` API keys before returning any error text.
pub fn redact_api_secrets(raw: &str) -> String {
    static RE_BEARER: OnceLock<Regex> = OnceLock::new();
    static RE_SK: OnceLock<Regex> = OnceLock::new();
    let re_bearer =
        RE_BEARER.get_or_init(|| Regex::new(r"(?i)\bBearer\s+[A-Za-z0-9._\-]{6,}").unwrap());
    let re_sk = RE_SK.get_or_init(|| Regex::new(r"\bsk-[A-Za-z0-9._\-]{6,}").unwrap());
    let s = re_bearer.replace_all(raw, "Bearer [REDACTED]");
    re_sk.replace_all(&s, "sk-[REDACTED]").to_string()
}

pub fn is_budget_exceeded_message(raw: &str) -> bool {
    let lower = raw.to_lowercase();
    lower.contains("budget_exceeded")
        || lower.contains("exceeded your current quota")
        || lower.contains("insufficient_quota")
        || lower.contains("quota exceeded")
        || lower.contains("budget has been exceeded")
}

pub fn format_error_message(raw: &str, fallback: &str) -> String {
    let safe = redact_api_secrets(raw);
    static RE_HTML: OnceLock<Regex> = OnceLock::new();
    let re_html = RE_HTML.get_or_init(|| Regex::new(r"(?i)<(?:!doctype|html|head|body)\b").unwrap());
    if re_html.is_match(&safe) {
        if safe.contains("524") && (safe.to_lowercase().contains("timeout") || safe.contains("逾時"))
        {
            return "高科 iAI 上游處理逾時（HTTP 524）。".to_string();
        }
        return format!("{fallback}（上游服務回傳網頁錯誤，已隱藏原始 HTML）");
    }

    if let Ok(val) = serde_json::from_str::<Value>(&safe) {
        if let Some(msg) = val
            .get("error")
            .and_then(|e| e.get("message"))
            .and_then(|m| m.as_str())
        {
            if !msg.trim().is_empty() {
                return redact_api_secrets(msg.trim());
            }
        }
        if let Some(msg) = val.get("message").and_then(|m| m.as_str()) {
            if !msg.trim().is_empty() {
                return redact_api_secrets(msg.trim());
            }
        }
    }

    let trimmed = safe.trim();
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed.chars().take(500).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn cleans_long_character_word_and_sentence_loops_while_keeping_natural_3x() {
        let loop_text = format!(
            "大家好，今天講{}，還有{}",
            "電子學".repeat(12),
            "啊".repeat(10)
        );
        let cleaned = clean_transcript_repetition(&loop_text);
        assert!(cleaned.contains("電子學"));
        assert!(!cleaned.contains("電子學電子學電子學"));
        assert!(!cleaned.contains("啊啊啊"));

        // 3x natural repetition is intentionally preserved
        let natural = "很重要很重要很重要，請記下來。";
        let natural_cleaned = clean_transcript_repetition(natural);
        assert_eq!(natural_cleaned, natural);
    }

    #[test]
    fn merges_segments_and_strips_boundary_overlap() {
        let seg1 = "今天我們先複習一階正合微分方程的判別條件。".to_string();
        let seg2 = "一階正合微分方程的判別條件。接著來看課堂例題一。".to_string();
        let merged = merge_transcript_segments(&[seg1, seg2]);
        assert_eq!(
            merged,
            "今天我們先複習一階正合微分方程的判別條件。\n\n接著來看課堂例題一。"
        );
    }

    #[test]
    fn extracts_common_transcript_shapes() {
        assert_eq!(extract_transcript(&json!("  hello  ")), "hello");
        assert_eq!(extract_transcript(&json!({"text": "逐字稿A"})), "逐字稿A");
        assert_eq!(
            extract_transcript(&json!({"data": {"transcript": "逐字稿B"}})),
            "逐字稿B"
        );
        assert_eq!(
            extract_transcript(&json!({"segments": [{"text": "第一句"}, {"text": "第二句"}]})),
            "第一句\n第二句"
        );
    }

    #[test]
    fn redacts_api_keys_and_formats_cloudflare_html() {
        let leaked = "Invalid auth Bearer sk-secret1234567890 for key sk-another987654";
        let redacted = redact_api_secrets(leaked);
        assert!(!redacted.contains("sk-secret1234567890"));
        assert!(!redacted.contains("sk-another987654"));
        assert!(redacted.contains("[REDACTED]"));

        let cf524 = "<!DOCTYPE html><html><title>524: A timeout occurred</title></html>";
        assert_eq!(
            format_error_message(cf524, "轉錄失敗"),
            "高科 iAI 上游處理逾時（HTTP 524）。"
        );

        assert!(is_budget_exceeded_message(
            "Error: budget_exceeded for team key"
        ));
        assert!(!is_budget_exceeded_message("HTTP 503 service loading"));
    }
}
