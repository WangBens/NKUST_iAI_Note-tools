use crate::zh_convert::to_traditional_chinese;
use regex::Regex;
use serde_json::Value;
use std::collections::HashSet;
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

fn is_cjk(c: char) -> bool {
    ('\u{4E00}'..='\u{9FFF}').contains(&c)
}

/// Unifies Simplified→Traditional Chinese (zh-TW) and restores readable Chinese
/// punctuation on long unpunctuated ASR paragraphs (1:1 mirror of `lib/study-text.ts`).
pub fn normalize_transcript_punctuation(value: &str) -> String {
    let trad = to_traditional_chinese(value);
    static RE_COMMA: OnceLock<Regex> = OnceLock::new();
    static RE_SEMI: OnceLock<Regex> = OnceLock::new();
    static RE_Q: OnceLock<Regex> = OnceLock::new();
    static RE_EXCL: OnceLock<Regex> = OnceLock::new();
    static RE_COLON: OnceLock<Regex> = OnceLock::new();
    static RE_CJK_SPACE: OnceLock<Regex> = OnceLock::new();

    let re_comma = RE_COMMA.get_or_init(|| Regex::new(r"([\u4e00-\u9fff])\s*,\s*").unwrap());
    let re_semi = RE_SEMI.get_or_init(|| Regex::new(r"([\u4e00-\u9fff])\s*;\s*").unwrap());
    let re_q = RE_Q.get_or_init(|| Regex::new(r"([\u4e00-\u9fff])\s*\?\s*").unwrap());
    let re_excl = RE_EXCL.get_or_init(|| Regex::new(r"([\u4e00-\u9fff])\s*!\s*").unwrap());
    let re_colon = RE_COLON.get_or_init(|| Regex::new(r"([\u4e00-\u9fff])\s*:\s*").unwrap());
    let re_cjk_space =
        RE_CJK_SPACE.get_or_init(|| Regex::new(r"([\u4e00-\u9fff])[ \t]+([\u4e00-\u9fff])").unwrap());

    let mut fence: Option<(char, usize)> = None;
    let mut out_lines = Vec::new();
    for line in trad.lines() {
        let trimmed = line.trim_start();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            let ch = trimmed.chars().next().unwrap();
            let count = trimmed.chars().take_while(|&c| c == ch).count();
            match fence {
                None => fence = Some((ch, count)),
                Some((fc, flen)) if fc == ch && count >= flen => fence = None,
                _ => {}
            }
            out_lines.push(line.to_string());
            continue;
        }
        if fence.is_some() {
            out_lines.push(line.to_string());
            continue;
        }

        let s = re_comma.replace_all(line, "${1}，");
        let s = re_semi.replace_all(&s, "${1}；");
        let s = re_q.replace_all(&s, "${1}？");
        let s = re_excl.replace_all(&s, "${1}！");
        let mut s = re_colon.replace_all(&s, "${1}：").to_string();

        let cjk_count = s.chars().filter(|&c| is_cjk(c)).count();
        let has_punct = s
            .chars()
            .any(|c| matches!(c, '。' | '！' | '？' | '.' | '!' | '?' | '；' | ';' | '，' | ','));

        if cjk_count >= 24 && !has_punct {
            s = re_cjk_space.replace_all(&s, "${1}，${2}").trim().to_string();
            if !s.chars().any(|c| matches!(c, '，' | '。' | '！' | '？')) && cjk_count >= 36 {
                for marker in [
                    "另外", "以及", "但是", "不過", "因為", "所以", "例如", "接著", "然後", "同時",
                    "包含", "並且",
                ] {
                    if let Some(pos) = s.find(marker) {
                        if s[..pos].chars().count() >= 8 {
                            s.insert(pos, '，');
                        }
                    }
                }
            }
            if !s.chars().any(|c| matches!(c, '，' | '。' | '！' | '？')) && cjk_count >= 36 {
                let mut chunked = String::with_capacity(s.len() + 16);
                let mut run = 0usize;
                let total_chars = s.chars().count();
                for (idx, ch) in s.chars().enumerate() {
                    chunked.push(ch);
                    if is_cjk(ch) {
                        run += 1;
                        if run >= 32 && total_chars.saturating_sub(idx + 1) >= 10 {
                            chunked.push('，');
                            run = 0;
                        }
                    }
                }
                s = chunked;
            }
            if !s
                .chars()
                .last()
                .map(|c| matches!(c, '。' | '！' | '？' | '.' | '!' | '?'))
                .unwrap_or(false)
            {
                s.push('。');
            }
        }
        out_lines.push(s);
    }

    out_lines.join("\n").trim().to_string()
}

/// Builds a concise Traditional Chinese + punctuation ASR `initial_prompt` (<= 150 tokens).
pub fn build_asr_initial_prompt(domain: &str, terms: &[String], course_hint: &str) -> String {
    let hint_trad = to_traditional_chinese(course_hint.trim());
    let domain_trad = to_traditional_chinese(domain.trim());

    let hint_terms: Vec<String> = hint_trad
        .split(|c: char| matches!(c, '，' | ',' | '、' | '/' | '／' | ';' | '；') || c.is_whitespace())
        .map(|s| s.trim().to_string())
        .filter(|s| s.chars().count() >= 2)
        .collect();

    let resolved_domain = if !domain_trad.is_empty() {
        domain_trad
    } else if let Some(first) = hint_terms.first() {
        first.clone()
    } else {
        "大學課程".to_string()
    };

    let mut seen = HashSet::new();
    let mut merged_terms: Vec<String> = Vec::new();
    for term in hint_terms
        .into_iter()
        .chain(terms.iter().map(|t| to_traditional_chinese(t.trim())))
    {
        let len = term.chars().count();
        if len < 2 || len > 28 {
            continue;
        }
        let key = term.to_ascii_lowercase();
        if seen.insert(key) {
            merged_terms.push(term);
            if merged_terms.len() >= 20 {
                break;
            }
        }
    }

    let prefix = if resolved_domain.contains("課程") {
        format!("以下是{resolved_domain}錄音，請使用繁體中文與完整標點符號。")
    } else {
        format!("以下是大學{resolved_domain}課程錄音，請使用繁體中文與完整標點符號。")
    };

    if merged_terms.is_empty() {
        return prefix.chars().take(180).collect();
    }

    let mut chosen: Vec<String> = Vec::new();
    for term in merged_terms {
        let mut candidate = format!("{prefix}常見術語：");
        if !chosen.is_empty() {
            candidate.push_str(&chosen.join("、"));
            candidate.push('、');
        }
        candidate.push_str(&term);
        candidate.push('。');
        if candidate.chars().count() > 170 {
            break;
        }
        chosen.push(term);
    }

    if chosen.is_empty() {
        prefix
    } else {
        format!("{prefix}常見術語：{}。", chosen.join("、"))
    }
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

    #[test]
    fn normalizes_simplified_unpunctuated_asr_transcript_identically_to_web() {
        let raw = "大家好今天我们要来介绍工程数学第一堂导论课程内容包含拉普拉斯转换和傅立叶级数以及常微分方程";
        let out = normalize_transcript_punctuation(raw);
        assert!(out.contains("工程數學"));
        assert!(out.contains("轉換"));
        assert!(out.contains("傅立葉級數"));
        assert!(out.ends_with('。'));
        assert!(out.contains('，'));
    }

    #[test]
    fn builds_initial_prompt_within_150_tokens_and_prioritizes_user_hint() {
        let terms: Vec<String> = vec![
            "Laplace", "Fourier", "ODE", "國科會", "ChatGPT", "線性代數", "偏微分方程",
        ]
        .into_iter()
        .map(String::from)
        .collect();
        let prompt = build_asr_initial_prompt("工程数学", &terms, "工程數學導論");
        assert!(prompt.contains("工程數學"));
        assert!(prompt.contains("繁體中文"));
        assert!(prompt.contains("Laplace"));
        assert!(prompt.contains("工程數學導論"));
        assert!(prompt.chars().count() <= 170);
    }
}
