use crate::asr_clean::{
    build_asr_initial_prompt, clean_transcript_repetition, extract_transcript,
    format_error_message, is_budget_exceeded_message, merge_transcript_segments,
    normalize_transcript_punctuation,
};
use crate::ffmpeg::{resolve_ffmpeg_binary, run_ffmpeg_segment, safe_extension, SEGMENT_SECONDS};
use axum::body::Body;
use axum::extract::{DefaultBodyLimit, Multipart, State};
use axum::http::header::{AUTHORIZATION, CONTENT_TYPE, ORIGIN};
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use bytes::Bytes;
use futures_util::StreamExt;
use reqwest::multipart::{Form, Part};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tempfile::TempDir;
use tokio::net::TcpListener;
use tokio::sync::{broadcast, mpsc, Mutex};
use tokio_stream::wrappers::ReceiverStream;

pub const MAX_FILE_MB: usize = 100;
pub const MAX_AUDIO_BYTES: usize = MAX_FILE_MB * 1024 * 1024;
pub const MAX_REQUEST_BYTES: usize = MAX_AUDIO_BYTES + 1024 * 1024;
pub const MAX_CHAT_REQUEST_BYTES: usize = 2 * 1024 * 1024;
pub const MAX_CHAT_RESPONSE_BYTES: usize = 16 * 1024 * 1024;
pub const CHAT_TIMEOUT_SECS: u64 = 15 * 60;
pub const REMOTE_ATTEMPTS: usize = 3;
const CHAT_CACHE_TTL: Duration = Duration::from_secs(30 * 60);
const CHAT_CACHE_MAX_BYTES: usize = 16 * 1024 * 1024;
const CHAT_PENDING_LIMIT: usize = 8;

#[derive(Clone, Debug)]
struct CachedChatResult {
    error: bool,
    status: u16,
    retry_after: Option<String>,
    message: String,
    payload: Option<Value>,
    bytes: usize,
}

enum ChatJobEntry {
    Pending(broadcast::Sender<Result<CachedChatResult, String>>),
    Finished {
        result: CachedChatResult,
        finished_at: Instant,
    },
}

#[derive(Clone)]
pub struct BridgeConfig {
    pub models_url: String,
    pub asr_url: String,
    pub chat_url: String,
    pub heartbeat_ms: u64,
    pub ffmpeg_bin: Option<PathBuf>,
}

impl Default for BridgeConfig {
    fn default() -> Self {
        Self {
            models_url: std::env::var("IAI_MODELS_URL").unwrap_or_else(|_| {
                "https://www.iai.nkust.edu.tw/aihub/v1/models".to_string()
            }),
            asr_url: std::env::var("IAI_ASR_URL").unwrap_or_else(|_| {
                "https://www.iai.nkust.edu.tw/aihub/v1/audio/transcriptions".to_string()
            }),
            chat_url: std::env::var("IAI_CHAT_URL").unwrap_or_else(|_| {
                "https://www.iai.nkust.edu.tw/aihub/v1/chat/completions".to_string()
            }),
            heartbeat_ms: std::env::var("IAI_CHAT_HEARTBEAT_MS")
                .ok()
                .and_then(|v| v.parse::<u64>().ok())
                .unwrap_or(10_000)
                .max(1_000),
            ffmpeg_bin: resolve_ffmpeg_binary(),
        }
    }
}

#[derive(Clone)]
struct AppState {
    config: BridgeConfig,
    http: reqwest::Client,
    cache_salt: [u8; 32],
    chat_jobs: Arc<Mutex<HashMap<String, ChatJobEntry>>>,
}

pub fn is_allowed_origin(origin: &str) -> bool {
    if origin.is_empty() {
        return true;
    }
    let lower = origin.to_ascii_lowercase();
    if lower == "http://tauri.localhost"
        || lower == "https://tauri.localhost"
        || lower == "tauri://localhost"
    {
        return true;
    }
    if let Some(rest) = lower
        .strip_prefix("http://localhost")
        .or_else(|| lower.strip_prefix("https://localhost"))
        .or_else(|| lower.strip_prefix("http://127.0.0.1"))
        .or_else(|| lower.strip_prefix("https://127.0.0.1"))
    {
        return rest.is_empty()
            || rest
                .strip_prefix(':')
                .map(|port| !port.is_empty() && port.chars().all(|c| c.is_ascii_digit()))
                .unwrap_or(false);
    }
    false
}

fn cors_headers(origin: &str) -> HeaderMap {
    let mut headers = HeaderMap::new();
    let allow_origin = if !origin.is_empty() && is_allowed_origin(origin) {
        origin
    } else {
        "http://tauri.localhost"
    };
    if let Ok(val) = HeaderValue::from_str(allow_origin) {
        headers.insert("access-control-allow-origin", val);
    }
    headers.insert(
        "access-control-allow-headers",
        HeaderValue::from_static("authorization, content-type"),
    );
    headers.insert(
        "access-control-allow-methods",
        HeaderValue::from_static("GET, POST, OPTIONS"),
    );
    headers.insert("cache-control", HeaderValue::from_static("no-store"));
    headers.insert(
        "x-content-type-options",
        HeaderValue::from_static("nosniff"),
    );
    headers
}

fn json_with_cors(status: StatusCode, origin: &str, body: Value) -> Response {
    let mut resp = (status, Json(body)).into_response();
    resp.headers_mut().extend(cors_headers(origin));
    resp
}

fn extract_origin(headers: &HeaderMap) -> String {
    headers
        .get(ORIGIN)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string()
}

fn extract_bearer(headers: &HeaderMap) -> Option<String> {
    let raw = headers.get(AUTHORIZATION)?.to_str().ok()?;
    if raw.starts_with("Bearer ") {
        Some(raw.to_string())
    } else {
        None
    }
}

fn ndjson_line(value: &Value) -> Bytes {
    let mut s = serde_json::to_string(value).unwrap_or_else(|_| "{}".to_string());
    s.push('\n');
    Bytes::from(s)
}

async fn handle_options(headers: HeaderMap) -> Response {
    let origin = extract_origin(&headers);
    let mut resp = StatusCode::NO_CONTENT.into_response();
    resp.headers_mut().extend(cors_headers(&origin));
    resp
}

async fn handle_health(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let origin = extract_origin(&headers);
    json_with_cors(
        StatusCode::OK,
        &origin,
        json!({
            "ok": true,
            "max_audio_bytes": MAX_AUDIO_BYTES,
            "segment_seconds": SEGMENT_SECONDS,
            "ffmpeg": state.config.ffmpeg_bin.is_some(),
            "runtime": "tauri-rust",
        }),
    )
}

pub const DEFAULT_FAST_MODEL: &str = "Furen-omni";
pub const DEFAULT_SUMMARY_MODEL: &str = "Furen-std";

const NON_CHAT_MODEL_IDS: &[&str] = &[
    "Asr",
    "Speaker",
    "Embedding",
    "Furen-reranker",
    "Pic-large",
    "Pic-small",
];

/// Returns true if the given model alias is a non-chat model (ASR/TTS/Embedding/Reranker/Image)
/// that must be excluded from the note-generation LLM selector.
pub fn is_non_chat_model_id(id: &str) -> bool {
    let trimmed = id.trim();
    if trimmed.is_empty() {
        return true;
    }
    if NON_CHAT_MODEL_IDS
        .iter()
        .any(|blocked| blocked.eq_ignore_ascii_case(trimmed))
    {
        return true;
    }
    let lower = trimmed.to_ascii_lowercase();
    lower == "whisper"
        || lower == "s2-pro"
        || lower.starts_with("bge-m3")
        || lower.contains("reranker")
        || lower.starts_with("pic-")
        || lower.starts_with("flux")
        || lower == "z-image"
}

pub fn filter_selectable_llm_model_ids(ids: &[String]) -> Vec<String> {
    ids.iter()
        .map(|s| s.trim())
        .filter(|s| !is_non_chat_model_id(s))
        .map(String::from)
        .collect()
}

async fn handle_models(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let origin = extract_origin(&headers);
    if !is_allowed_origin(&origin) {
        return json_with_cors(
            StatusCode::FORBIDDEN,
            &origin,
            json!({ "error": { "message": "只允許應用程式本身呼叫模型驗證介面。" } }),
        );
    }
    let Some(authorization) = extract_bearer(&headers) else {
        return json_with_cors(
            StatusCode::UNAUTHORIZED,
            &origin,
            json!({ "error": { "message": "缺少 API Key。" } }),
        );
    };

    let resp = match state
        .http
        .get(&state.config.models_url)
        .header(AUTHORIZATION, &authorization)
        .header("accept", "application/json")
        .timeout(Duration::from_secs(20))
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            return json_with_cors(
                StatusCode::BAD_GATEWAY,
                &origin,
                json!({ "error": { "message": format!("連線高科 iAI 失敗：{e}") } }),
            );
        }
    };

    let status = resp.status();
    let raw = match resp.text().await {
        Ok(t) => t,
        Err(e) => {
            return json_with_cors(
                StatusCode::BAD_GATEWAY,
                &origin,
                json!({ "error": { "message": format!("讀取高科 iAI 回應失敗：{e}") } }),
            );
        }
    };

    if !status.is_success() {
        let msg = format_error_message(&raw, &format!("高科 iAI 驗證失敗（HTTP {}）", status.as_u16()));
        return json_with_cors(status, &origin, json!({ "error": { "message": msg } }));
    }

    match serde_json::from_str::<Value>(&raw) {
        Ok(parsed) => json_with_cors(StatusCode::OK, &origin, parsed),
        Err(_) => {
            let msg = format_error_message(&raw, "高科 iAI 回傳非 JSON 格式回應，請確認服務狀態後再試。");
            json_with_cors(
                StatusCode::BAD_GATEWAY,
                &origin,
                json!({ "error": { "message": msg } }),
            )
        }
    }
}

fn prune_chat_jobs(jobs: &mut HashMap<String, ChatJobEntry>) {
    let now = Instant::now();
    jobs.retain(|_, entry| match entry {
        ChatJobEntry::Pending(_) => true,
        ChatJobEntry::Finished { finished_at, .. } => now.duration_since(*finished_at) <= CHAT_CACHE_TTL,
    });

    let mut total_bytes: usize = jobs
        .values()
        .map(|entry| match entry {
            ChatJobEntry::Finished { result, .. } => result.bytes,
            ChatJobEntry::Pending(_) => 0,
        })
        .sum();

    if total_bytes > CHAT_CACHE_MAX_BYTES || jobs.len() > 64 {
        let finished_keys: Vec<String> = jobs
            .iter()
            .filter_map(|(k, v)| match v {
                ChatJobEntry::Finished { .. } => Some(k.clone()),
                ChatJobEntry::Pending(_) => None,
            })
            .collect();
        for key in finished_keys {
            if total_bytes <= CHAT_CACHE_MAX_BYTES && jobs.len() <= 64 {
                break;
            }
            if let Some(ChatJobEntry::Finished { result, .. }) = jobs.remove(&key) {
                total_bytes = total_bytes.saturating_sub(result.bytes);
            }
        }
    }
}

async fn execute_shared_chat(
    state: AppState,
    authorization: String,
    payload: Value,
) -> Result<CachedChatResult, (StatusCode, String)> {
    let body_str =
        serde_json::to_string(&payload).map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;

    let mut hasher = Sha256::new();
    hasher.update(state.cache_salt);
    hasher.update(authorization.as_bytes());
    hasher.update(b"\0");
    hasher.update(body_str.as_bytes());
    let key = hex::encode(hasher.finalize());

    let rx_opt = {
        let mut jobs = state.chat_jobs.lock().await;
        prune_chat_jobs(&mut jobs);
        if let Some(entry) = jobs.get(&key) {
            match entry {
                ChatJobEntry::Finished { result, .. } => return Ok(result.clone()),
                ChatJobEntry::Pending(tx) => Some(tx.subscribe()),
            }
        } else {
            let pending_count = jobs
                .values()
                .filter(|v| matches!(v, ChatJobEntry::Pending(_)))
                .count();
            if pending_count >= CHAT_PENDING_LIMIT {
                return Err((
                    StatusCode::TOO_MANY_REQUESTS,
                    "處理器忙碌，請稍後續跑；尚未送出新的 IAI 請求。".to_string(),
                ));
            }
            let (tx, _) = broadcast::channel(4);
            jobs.insert(key.clone(), ChatJobEntry::Pending(tx.clone()));

            let state_bg = state.clone();
            let key_bg = key.clone();
            let auth_bg = authorization;
            let body_bg = body_str;
            tokio::spawn(async move {
                let outcome = perform_upstream_chat(&state_bg, &auth_bg, body_bg).await;
                let mut jobs = state_bg.chat_jobs.lock().await;
                match &outcome {
                    Ok(res) if !res.error && res.bytes <= CHAT_CACHE_MAX_BYTES => {
                        jobs.insert(
                            key_bg,
                            ChatJobEntry::Finished {
                                result: res.clone(),
                                finished_at: Instant::now(),
                            },
                        );
                        prune_chat_jobs(&mut jobs);
                    }
                    _ => {
                        jobs.remove(&key_bg);
                    }
                }
                let _ = tx.send(outcome);
            });

            Some(
                match jobs.get(&key) {
                    Some(ChatJobEntry::Pending(tx)) => tx.subscribe(),
                    _ => unreachable!(),
                },
            )
        }
    };

    if let Some(mut rx) = rx_opt {
        match rx.recv().await {
            Ok(Ok(res)) => Ok(res),
            Ok(Err(msg)) => Err((StatusCode::BAD_GATEWAY, msg)),
            Err(_) => Err((StatusCode::BAD_GATEWAY, "LLM 處理任務意外中斷。".to_string())),
        }
    } else {
        Err((StatusCode::BAD_GATEWAY, "LLM 處理失敗。".to_string()))
    }
}

async fn perform_upstream_chat(
    state: &AppState,
    authorization: &str,
    body_str: String,
) -> Result<CachedChatResult, String> {
    let resp = state
        .http
        .post(&state.config.chat_url)
        .header(AUTHORIZATION, authorization)
        .header(CONTENT_TYPE, "application/json")
        .header("accept-encoding", "identity")
        .timeout(Duration::from_secs(CHAT_TIMEOUT_SECS))
        .body(body_str)
        .send()
        .await
        .map_err(|e| format!("連線高科 iAI 失敗：{e}"))?;

    let status = resp.status().as_u16();
    let ok = resp.status().is_success();
    let retry_after = resp
        .headers()
        .get("retry-after")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    let mut buf = Vec::new();
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| format!("讀取 iAI 回覆失敗：{e}"))?;
        if buf.len() + chunk.len() > MAX_CHAT_RESPONSE_BYTES {
            return Err("IAI 回覆超過處理器安全大小限制".to_string());
        }
        buf.extend_from_slice(&chunk);
    }

    let raw = String::from_utf8_lossy(&buf).to_string();
    if !ok {
        return Ok(CachedChatResult {
            error: true,
            status,
            retry_after,
            message: format_error_message(&raw, &format!("IAI 回傳 HTTP {status}")),
            payload: None,
            bytes: buf.len(),
        });
    }

    let parsed: Value =
        serde_json::from_str(&raw).map_err(|_| "LLM 回傳格式不是有效的 JSON。".to_string())?;
    if parsed.is_null() {
        return Err("LLM 沒有回傳結果。".to_string());
    }

    Ok(CachedChatResult {
        error: false,
        status,
        retry_after,
        message: String::new(),
        payload: Some(parsed),
        bytes: buf.len(),
    })
}

async fn handle_chat_completion(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let origin = extract_origin(&headers);
    if !is_allowed_origin(&origin) {
        return json_with_cors(
            StatusCode::FORBIDDEN,
            &origin,
            json!({ "error": { "message": "只允許網站本身呼叫 LLM 處理器。" } }),
        );
    }
    let Some(authorization) = extract_bearer(&headers) else {
        return json_with_cors(
            StatusCode::UNAUTHORIZED,
            &origin,
            json!({ "error": { "message": "缺少 API Key。" } }),
        );
    };
    if body.len() > MAX_CHAT_REQUEST_BYTES {
        return json_with_cors(
            StatusCode::PAYLOAD_TOO_LARGE,
            &origin,
            json!({ "error": { "message": "LLM 請求內容過大。" } }),
        );
    }

    let mut payload: Value = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(_) => {
            return json_with_cors(
                StatusCode::BAD_REQUEST,
                &origin,
                json!({ "error": { "message": "LLM 請求不是有效的 JSON。" } }),
            )
        }
    };

    let valid_shape = payload
        .get("messages")
        .map(|m| m.is_array())
        .unwrap_or(false)
        && payload.get("model").map(|m| m.is_string()).unwrap_or(false);
    if !valid_shape {
        return json_with_cors(
            StatusCode::BAD_REQUEST,
            &origin,
            json!({ "error": { "message": "LLM 請求缺少模型或訊息。" } }),
        );
    }

    // Enforce `enable_thinking: false` by default (matching `local/iai-bridge.mjs`)
    if let Some(obj) = payload.as_object_mut() {
        obj.entry("chat_template_kwargs")
            .or_insert_with(|| json!({ "enable_thinking": false }));
    }

    let (tx, rx) = mpsc::channel::<Result<Bytes, std::io::Error>>(16);
    let heartbeat_ms = state.config.heartbeat_ms;

    tokio::spawn(async move {
        let _ = tx
            .send(Ok(ndjson_line(&json!({
                "type": "progress",
                "stage": "waiting",
                "message": "請勿關閉此頁面；iAI 已收到內容，正在處理。",
            }))))
            .await;

        let tx_hb = tx.clone();
        let hb_task = tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_millis(heartbeat_ms));
            interval.tick().await; // skip immediate first tick
            loop {
                interval.tick().await;
                if tx_hb
                    .send(Ok(ndjson_line(&json!({
                        "type": "progress",
                        "stage": "waiting",
                        "message": "iAI 仍在處理；連線正常，請勿關閉此頁面。",
                    }))))
                    .await
                    .is_err()
                {
                    break;
                }
            }
        });

        let outcome = execute_shared_chat(state, authorization, payload).await;
        hb_task.abort();

        match outcome {
            Ok(res) if res.error => {
                let _ = tx
                    .send(Ok(ndjson_line(&json!({
                        "type": "error",
                        "status": res.status,
                        "retryAfter": res.retry_after,
                        "message": res.message,
                    }))))
                    .await;
            }
            Ok(res) => {
                let _ = tx
                    .send(Ok(ndjson_line(&json!({
                        "type": "result",
                        "payload": res.payload,
                    }))))
                    .await;
            }
            Err((status, message)) => {
                let _ = tx
                    .send(Ok(ndjson_line(&json!({
                        "type": "error",
                        "status": status.as_u16(),
                        "message": message,
                    }))))
                    .await;
            }
        }
    });

    let stream = ReceiverStream::new(rx);
    let mut resp = Response::new(Body::from_stream(stream));
    *resp.status_mut() = StatusCode::OK;
    let h = resp.headers_mut();
    h.extend(cors_headers(&origin));
    h.insert(
        CONTENT_TYPE,
        HeaderValue::from_static("application/x-ndjson; charset=utf-8"),
    );
    h.insert("x-accel-buffering", HeaderValue::from_static("no"));
    resp
}

fn retry_delay_ms(retry_after: Option<&str>, attempt: usize) -> u64 {
    if let Some(ra) = retry_after {
        if let Ok(sec) = ra.trim().parse::<f64>() {
            if sec.is_finite() && sec >= 0.0 {
                return (sec * 1000.0).min(30_000.0) as u64;
            }
        }
    }
    (1500_u64 * (1_u64 << attempt)).min(12_000)
}

async fn sample_domain_initial_prompt(
    state: &AppState,
    first_segment_text: &str,
    course_hint: &str,
    prompt_model: &str,
    authorization: &str,
) -> String {
    let fallback = build_asr_initial_prompt("", &[], course_hint);
    let sample: String = first_segment_text.trim().chars().take(1500).collect();
    if sample.is_empty() {
        return fallback;
    }

    let model = if prompt_model.is_empty() {
        "Furen-omni"
    } else {
        prompt_model
    };
    let hint_line = if course_hint.is_empty() {
        String::new()
    } else {
        format!("\n使用者提供的課程／關鍵字提示：{course_hint}")
    };

    let body = json!({
        "model": model,
        "temperature": 0.1,
        "max_tokens": 256,
        "chat_template_kwargs": { "enable_thinking": false },
        "messages": [
            {
                "role": "system",
                "content": "你是課程領域與核心術語取樣器。根據前 2-3 分鐘課堂逐字稿，判斷「學科領域」與 15-20 個最常出現或最可能出現的中英文核心術語（含正確英文拼法）。只回傳純 JSON：{\"domain\":\"學科名稱\",\"terms\":[\"術語1\",\"術語2\"]}，不輸出其他文字。"
            },
            {
                "role": "user",
                "content": format!("請分析以下前導課堂逐字稿並輸出學科領域與 15-20 個核心術語 JSON：{hint_line}\n\n{sample}")
            }
        ]
    });

    let Ok(resp) = state
        .http
        .post(&state.config.chat_url)
        .header(AUTHORIZATION, authorization)
        .header(CONTENT_TYPE, "application/json")
        .timeout(Duration::from_secs(20))
        .json(&body)
        .send()
        .await
    else {
        return fallback;
    };

    if !resp.status().is_success() {
        return fallback;
    }
    let Ok(payload) = resp.json::<Value>().await else {
        return fallback;
    };
    let raw_content = payload["choices"][0]["message"]["content"]
        .as_str()
        .unwrap_or("")
        .trim();
    let cleaned = raw_content
        .trim_start_matches("```json")
        .trim_start_matches("```")
        .trim_end_matches("```")
        .trim();
    let Ok(parsed) = serde_json::from_str::<Value>(cleaned) else {
        return fallback;
    };
    let domain = parsed["domain"].as_str().unwrap_or("");
    let terms: Vec<String> = parsed["terms"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(|s| s.to_string()))
                .collect()
        })
        .unwrap_or_default();
    if domain.is_empty() && terms.is_empty() {
        return fallback;
    }
    build_asr_initial_prompt(domain, &terms, course_hint)
}

async fn transcribe_segment(
    state: &AppState,
    part_path: &PathBuf,
    authorization: &str,
    tx: &mpsc::Sender<Result<Bytes, std::io::Error>>,
    index: usize,
    total: usize,
    initial_prompt: &str,
) -> Result<String, String> {
    let bytes = tokio::fs::read(part_path)
        .await
        .map_err(|e| format!("讀取分段音檔失敗：{e}"))?;
    let file_name = part_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("segment.mp3")
        .to_string();

    for attempt in 0..REMOTE_ATTEMPTS {
        let part = Part::bytes(bytes.clone())
            .file_name(file_name.clone())
            .mime_str("audio/mpeg")
            .map_err(|e| e.to_string())?;
        let mut form = Form::new()
            .part("file", part)
            .text("model", "Asr")
            .text("response_format", "json")
            .text("language", "zh");
        if !initial_prompt.trim().is_empty() {
            form = form.text("prompt", initial_prompt.trim().to_string());
        }

        let resp = state
            .http
            .post(&state.config.asr_url)
            .header(AUTHORIZATION, authorization)
            .multipart(form)
            .timeout(Duration::from_secs(300))
            .send()
            .await
            .map_err(|e| format!("連線高科 iAI 失敗：{e}"))?;

        let status = resp.status().as_u16();
        let ok = resp.status().is_success();
        let retry_after = resp
            .headers()
            .get("retry-after")
            .and_then(|v| v.to_str().ok())
            .map(|s| s.to_string());
        let raw = resp
            .text()
            .await
            .map_err(|e| format!("讀取 Asr 回應失敗：{e}"))?;

        if ok {
            let parsed = serde_json::from_str::<Value>(&raw).unwrap_or_else(|_| Value::String(raw));
            let text = extract_transcript(&parsed);
            if text.is_empty() {
                return Err("IAI 已回應，但分段逐字稿是空白。".to_string());
            }
            return Ok(text);
        }

        let message = format_error_message(&raw, "轉錄失敗");
        if is_budget_exceeded_message(&format!("{message}\n{raw}")) {
            return Err("iAI API 額度已用完（budget_exceeded），不是 Asr 未回應。請到高科 iAI 後台提高或重設額度後再試。".to_string());
        }

        let retryable = matches!(status, 429 | 503 | 504);
        if !retryable || attempt == REMOTE_ATTEMPTS - 1 {
            return Err(format!("IAI HTTP {status}：{message}"));
        }

        let percent = 18 + ((index as f64 / total as f64) * 72.0).round() as u64;
        let _ = tx
            .send(Ok(ndjson_line(&json!({
                "type": "progress",
                "stage": "waiting",
                "percent": percent,
                "current": index,
                "total": total,
                "message": format!("第 {} 段收到 HTTP {}，正在等待後重試（第 {} 次）。", index + 1, status, attempt + 1),
            }))))
            .await;

        tokio::time::sleep(Duration::from_millis(retry_delay_ms(
            retry_after.as_deref(),
            attempt,
        )))
        .await;
    }

    Err("IAI 分段轉錄重試次數已用完。".to_string())
}

async fn handle_transcription(
    State(state): State<AppState>,
    headers: HeaderMap,
    mut multipart: Multipart,
) -> Response {
    let origin = extract_origin(&headers);
    if !is_allowed_origin(&origin) {
        return json_with_cors(
            StatusCode::FORBIDDEN,
            &origin,
            json!({ "error": { "message": "只允許本機 DEMO 呼叫錄音處理器。" } }),
        );
    }
    let Some(authorization) = extract_bearer(&headers) else {
        return json_with_cors(
            StatusCode::UNAUTHORIZED,
            &origin,
            json!({ "error": { "message": "缺少 API Key。" } }),
        );
    };

    let mut file_name = String::from("audio.mp3");
    let mut audio_bytes: Option<Vec<u8>> = None;
    let mut course_hint = String::new();
    let mut prompt_model = String::new();

    while let Ok(Some(field)) = multipart.next_field().await {
        match field.name() {
            Some("file") => {
                if let Some(name) = field.file_name() {
                    file_name = name.to_string();
                }
                match field.bytes().await {
                    Ok(data) => {
                        if data.len() > MAX_AUDIO_BYTES {
                            return json_with_cors(
                                StatusCode::PAYLOAD_TOO_LARGE,
                                &origin,
                                json!({ "error": { "message": format!("單一錄音檔不可超過 {MAX_FILE_MB} MB。") } }),
                            );
                        }
                        audio_bytes = Some(data.to_vec());
                    }
                    Err(_) => {
                        return json_with_cors(
                            StatusCode::BAD_REQUEST,
                            &origin,
                            json!({ "error": { "message": "讀取錄音檔失敗。" } }),
                        );
                    }
                }
            }
            Some("course_hint") => {
                if let Ok(text) = field.text().await {
                    course_hint = text.trim().chars().take(200).collect();
                }
            }
            Some("prompt_model") => {
                if let Ok(text) = field.text().await {
                    prompt_model = text.trim().chars().take(64).collect();
                }
            }
            _ => {}
        }
    }

    let Some(audio_data) = audio_bytes.filter(|b| !b.is_empty()) else {
        return json_with_cors(
            StatusCode::BAD_REQUEST,
            &origin,
            json!({ "error": { "message": "沒有收到有效錄音檔。" } }),
        );
    };

    let (tx, rx) = mpsc::channel::<Result<Bytes, std::io::Error>>(32);
    tokio::spawn(async move {
        let input_bytes = audio_data.len();
        let _ = tx
            .send(Ok(ndjson_line(&json!({
                "type": "progress",
                "stage": "preparing",
                "percent": 4,
                "message": "錄音已送達本機處理器，正在準備轉碼。",
            }))))
            .await;

        let Some(ffmpeg_bin) = state.config.ffmpeg_bin.clone() else {
            let _ = tx
                .send(Ok(ndjson_line(&json!({
                    "type": "error",
                    "message": "找不到內建音訊轉碼器（ffmpeg），請重新安裝應用程式。",
                }))))
                .await;
            return;
        };

        let workspace = match TempDir::new() {
            Ok(dir) => dir,
            Err(e) => {
                let _ = tx
                    .send(Ok(ndjson_line(&json!({
                        "type": "error",
                        "message": format!("建立暫存目錄失敗：{e}"),
                    }))))
                    .await;
                return;
            }
        };

        let input_path = workspace
            .path()
            .join(format!("input{}", safe_extension(&file_name)));
        let output_pattern = workspace.path().join("segment-%03d.mp3");

        if let Err(e) = tokio::fs::write(&input_path, &audio_data).await {
            let _ = tx
                .send(Ok(ndjson_line(&json!({
                    "type": "error",
                    "message": format!("寫入暫存錄音失敗：{e}"),
                }))))
                .await;
            return;
        }

        let _ = tx
            .send(Ok(ndjson_line(&json!({
                "type": "progress",
                "stage": "preparing",
                "percent": 10,
                "message": format!("正在壓縮錄音並切成 {} 分鐘中文辨識小段。", SEGMENT_SECONDS / 60),
            }))))
            .await;

        if let Err(err) = run_ffmpeg_segment(&ffmpeg_bin, &input_path, &output_pattern).await {
            let _ = tx
                .send(Ok(ndjson_line(&json!({ "type": "error", "message": err }))))
                .await;
            return;
        }

        let mut segments: Vec<PathBuf> = match std::fs::read_dir(workspace.path()) {
            Ok(entries) => entries
                .flatten()
                .map(|e| e.path())
                .filter(|p| {
                    p.file_name()
                        .and_then(|n| n.to_str())
                        .map(|n| n.starts_with("segment-") && n.ends_with(".mp3"))
                        .unwrap_or(false)
                })
                .collect(),
            Err(e) => {
                let _ = tx
                    .send(Ok(ndjson_line(&json!({
                        "type": "error",
                        "message": format!("讀取轉碼分段失敗：{e}"),
                    }))))
                    .await;
                return;
            }
        };
        segments.sort();

        if segments.is_empty() {
            let _ = tx
                .send(Ok(ndjson_line(&json!({
                    "type": "error",
                    "message": "錄音轉碼完成，但沒有產生可上傳的分段。",
                }))))
                .await;
            return;
        }

        let total = segments.len();
        let _ = tx
            .send(Ok(ndjson_line(&json!({
                "type": "progress",
                "stage": "transcribing",
                "percent": 18,
                "current": 0,
                "total": total,
                "message": format!("轉碼完成，將逐段送往高科 iAI（共 {total} 段）。"),
            }))))
            .await;

        let mut transcripts = Vec::with_capacity(total);
        let mut active_prompt = if !course_hint.is_empty() {
            build_asr_initial_prompt("", &[], &course_hint)
        } else {
            "請使用繁體中文與完整中文標點符號輸出課堂逐字稿。".to_string()
        };

        for (index, seg_path) in segments.iter().enumerate() {
            let start_pct = 18 + ((index as f64 / total as f64) * 72.0).round() as u64;
            let _ = tx
                .send(Ok(ndjson_line(&json!({
                    "type": "progress",
                    "stage": "transcribing",
                    "percent": start_pct,
                    "current": index,
                    "total": total,
                    "message": format!("第 {}/{total} 段已送往 Asr，等待 iAI 回傳。", index + 1),
                }))))
                .await;

            match transcribe_segment(
                &state,
                seg_path,
                &authorization,
                &tx,
                index,
                total,
                &active_prompt,
            )
            .await
            {
                Ok(text) => {
                    let cleaned_seg = clean_transcript_repetition(&text);
                    transcripts.push(cleaned_seg.clone());
                    let done_pct =
                        18 + (((index + 1) as f64 / total as f64) * 72.0).round() as u64;
                    let _ = tx
                        .send(Ok(ndjson_line(&json!({
                            "type": "progress",
                            "stage": "transcribing",
                            "percent": done_pct,
                            "current": index + 1,
                            "total": total,
                            "message": format!("IAI 已回傳第 {}/{total} 段逐字稿。", index + 1),
                        }))))
                        .await;

                    if index == 0 && total > 1 {
                        let _ = tx
                            .send(Ok(ndjson_line(&json!({
                                "type": "progress",
                                "stage": "sampling",
                                "percent": done_pct,
                                "current": 1,
                                "total": total,
                                "message": "正在依第 1 段內容辨識學科領域與核心術語，強化後續轉錄精準度…",
                            }))))
                            .await;
                        active_prompt = sample_domain_initial_prompt(
                            &state,
                            &cleaned_seg,
                            &course_hint,
                            &prompt_model,
                            &authorization,
                        )
                        .await;
                    }
                }
                Err(err) => {
                    let _ = tx
                        .send(Ok(ndjson_line(&json!({ "type": "error", "message": err }))))
                        .await;
                    return;
                }
            }
        }

        let merged = normalize_transcript_punctuation(&merge_transcript_segments(&transcripts));
        let _ = tx
            .send(Ok(ndjson_line(&json!({
                "type": "result",
                "text": merged,
                "bridge": {
                    "input_bytes": input_bytes,
                    "segments": total,
                    "segment_seconds": SEGMENT_SECONDS,
                    "repetition_cleanup": true,
                    "traditional_normalized": true,
                    "initial_prompt_used": !active_prompt.is_empty(),
                },
            }))))
            .await;
    });

    let stream = ReceiverStream::new(rx);
    let mut resp = Response::new(Body::from_stream(stream));
    *resp.status_mut() = StatusCode::OK;
    let h = resp.headers_mut();
    h.extend(cors_headers(&origin));
    h.insert(
        CONTENT_TYPE,
        HeaderValue::from_static("application/x-ndjson; charset=utf-8"),
    );
    h.insert("x-accel-buffering", HeaderValue::from_static("no"));
    resp
}

pub fn build_router(config: BridgeConfig) -> Router {
    let mut salt = [0u8; 32];
    let now_nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let seed = Sha256::digest(format!("nkust-iai-{}-{now_nanos}", std::process::id()).as_bytes());
    salt.copy_from_slice(&seed[..32]);

    let state = AppState {
        config,
        http: reqwest::Client::new(),
        cache_salt: salt,
        chat_jobs: Arc::new(Mutex::new(HashMap::new())),
    };

    Router::new()
        .route("/health", get(handle_health).options(handle_options))
        .route("/v1/models", get(handle_models).options(handle_options))
        .route(
            "/v1/audio/transcriptions",
            post(handle_transcription).options(handle_options),
        )
        .route(
            "/v1/chat/completions",
            post(handle_chat_completion).options(handle_options),
        )
        .layer(DefaultBodyLimit::max(MAX_REQUEST_BYTES))
        .with_state(state)
}

pub async fn start_embedded_bridge(config: BridgeConfig) -> Result<String, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("無法綁定本機橋接埠：{e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("無法取得本機橋接埠：{e}"))?
        .port();
    let app = build_router(config);

    tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });

    Ok(format!("http://127.0.0.1:{port}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::Request;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tower::ServiceExt;

    #[test]
    fn cors_allows_tauri_v2_and_localhost_origins_only() {
        assert!(is_allowed_origin("http://tauri.localhost"));
        assert!(is_allowed_origin("https://tauri.localhost"));
        assert!(is_allowed_origin("tauri://localhost"));
        assert!(is_allowed_origin("http://localhost:5173"));
        assert!(is_allowed_origin("http://127.0.0.1:3000"));
        assert!(!is_allowed_origin("https://evil.example.com"));
        assert!(!is_allowed_origin("http://tauri.localhost.evil.com"));
    }

    #[tokio::test]
    async fn health_endpoint_returns_cors_for_tauri_origin() {
        let app = build_router(BridgeConfig {
            ffmpeg_bin: None,
            ..BridgeConfig::default()
        });
        let req = Request::builder()
            .uri("/health")
            .header(ORIGIN, "http://tauri.localhost")
            .body(Body::empty())
            .unwrap();
        let resp = app.oneshot(req).await.unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        assert_eq!(
            resp.headers()
                .get("access-control-allow-origin")
                .unwrap()
                .to_str()
                .unwrap(),
            "http://tauri.localhost"
        );
    }

    #[tokio::test]
    async fn chat_enforces_enable_thinking_false_sends_heartbeat_and_deduplicates_by_key() {
        let hits = Arc::new(AtomicUsize::new(0));
        let saw_thinking_false = Arc::new(AtomicUsize::new(0));
        let hits_c = hits.clone();
        let think_c = saw_thinking_false.clone();

        let mock_upstream = Router::new().route(
            "/v1/chat/completions",
            post(move |headers: HeaderMap, Json(body): Json<Value>| {
                let hits = hits_c.clone();
                let think = think_c.clone();
                async move {
                    hits.fetch_add(1, Ordering::SeqCst);
                    if body["chat_template_kwargs"]["enable_thinking"] == json!(false) {
                        think.fetch_add(1, Ordering::SeqCst);
                    }
                    let key_tag = headers
                        .get(AUTHORIZATION)
                        .and_then(|v| v.to_str().ok())
                        .unwrap_or("none")
                        .to_string();
                    tokio::time::sleep(Duration::from_millis(120)).await;
                    Json(json!({
                        "choices": [{ "message": { "content": format!("ok-{key_tag}") } }]
                    }))
                }
            }),
        );

        let mock_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mock_port = mock_listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            let _ = axum::serve(mock_listener, mock_upstream).await;
        });

        let bridge_url = start_embedded_bridge(BridgeConfig {
            chat_url: format!("http://127.0.0.1:{mock_port}/v1/chat/completions"),
            heartbeat_ms: 1000,
            ..BridgeConfig::default()
        })
        .await
        .unwrap();

        let client = reqwest::Client::new();
        let payload = json!({
            "model": "Furen-std",
            "messages": [{"role": "user", "content": "test"}]
        });

        // Two concurrent identical requests with the SAME key must deduplicate to 1 upstream call
        let (r1, r2) = tokio::join!(
            client
                .post(format!("{bridge_url}/v1/chat/completions"))
                .header(ORIGIN, "tauri://localhost")
                .header(AUTHORIZATION, "Bearer key-alpha")
                .json(&payload)
                .send(),
            client
                .post(format!("{bridge_url}/v1/chat/completions"))
                .header(ORIGIN, "tauri://localhost")
                .header(AUTHORIZATION, "Bearer key-alpha")
                .json(&payload)
                .send(),
        );
        let t1 = r1.unwrap().text().await.unwrap();
        let t2 = r2.unwrap().text().await.unwrap();
        assert!(t1.contains("ok-Bearer key-alpha"));
        assert!(t2.contains("ok-Bearer key-alpha"));
        assert_eq!(hits.load(Ordering::SeqCst), 1);
        assert_eq!(saw_thinking_false.load(Ordering::SeqCst), 1);

        // Different API key MUST NOT share the cached response
        let r3 = client
            .post(format!("{bridge_url}/v1/chat/completions"))
            .header(ORIGIN, "http://tauri.localhost")
            .header(AUTHORIZATION, "Bearer key-beta")
            .json(&payload)
            .send()
            .await
            .unwrap()
            .text()
            .await
            .unwrap();
        assert!(r3.contains("ok-Bearer key-beta"));
        assert_eq!(hits.load(Ordering::SeqCst), 2);
    }

    #[tokio::test]
    async fn audio_transcription_runs_ffmpeg_retries_503_and_cleans_asr_loops() {
        let Some(ffmpeg_bin) = resolve_ffmpeg_binary() else {
            return; // skip if no local ffmpeg binary is staged
        };

        let attempts = Arc::new(AtomicUsize::new(0));
        let attempts_c = attempts.clone();

        let mock_asr = Router::new().route(
            "/v1/audio/transcriptions",
            post(move || {
                let attempts = attempts_c.clone();
                async move {
                    let n = attempts.fetch_add(1, Ordering::SeqCst);
                    if n == 0 {
                        (
                            StatusCode::SERVICE_UNAVAILABLE,
                            [("retry-after", "0")],
                            Json(json!({ "error": { "message": "model loading" } })),
                        )
                            .into_response()
                    } else {
                        (
                            StatusCode::OK,
                            Json(json!({
                                "text": format!("今天介紹{}與阻抗匹配。", "電路學".repeat(8))
                            })),
                        )
                            .into_response()
                    }
                }
            }),
        );

        let mock_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mock_port = mock_listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            let _ = axum::serve(mock_listener, mock_asr).await;
        });

        let bridge_url = start_embedded_bridge(BridgeConfig {
            asr_url: format!("http://127.0.0.1:{mock_port}/v1/audio/transcriptions"),
            ffmpeg_bin: Some(ffmpeg_bin),
            ..BridgeConfig::default()
        })
        .await
        .unwrap();

        // Build a valid 0.5-second 16kHz 16-bit mono PCM WAV in memory
        let sample_rate: u32 = 16_000;
        let num_samples: u32 = sample_rate / 2;
        let data_size: u32 = num_samples * 2;
        let mut wav = Vec::with_capacity((44 + data_size) as usize);
        wav.extend_from_slice(b"RIFF");
        wav.extend_from_slice(&(36 + data_size).to_le_bytes());
        wav.extend_from_slice(b"WAVEfmt ");
        wav.extend_from_slice(&16u32.to_le_bytes());
        wav.extend_from_slice(&1u16.to_le_bytes()); // PCM
        wav.extend_from_slice(&1u16.to_le_bytes()); // mono
        wav.extend_from_slice(&sample_rate.to_le_bytes());
        wav.extend_from_slice(&(sample_rate * 2).to_le_bytes());
        wav.extend_from_slice(&2u16.to_le_bytes());
        wav.extend_from_slice(&16u16.to_le_bytes());
        wav.extend_from_slice(b"data");
        wav.extend_from_slice(&data_size.to_le_bytes());
        wav.resize(44 + data_size as usize, 0u8);

        let part = Part::bytes(wav)
            .file_name("demo.wav")
            .mime_str("audio/wav")
            .unwrap();
        let form = Form::new().part("file", part);

        let body = reqwest::Client::new()
            .post(format!("{bridge_url}/v1/audio/transcriptions"))
            .header(ORIGIN, "http://tauri.localhost")
            .header(AUTHORIZATION, "Bearer test-key")
            .multipart(form)
            .send()
            .await
            .unwrap()
            .text()
            .await
            .unwrap();

        assert!(body.contains(r#""type":"progress""#));
        assert!(body.contains(r#""type":"result""#));
        assert!(body.contains("今天介紹電路學與阻抗匹配。"));
        assert!(!body.contains("電路學電路學電路學"));
        assert_eq!(attempts.load(Ordering::SeqCst), 2);
    }

    #[tokio::test]
    async fn models_endpoint_proxies_json_and_converts_upstream_html_to_json_error() {
        let mock_upstream = Router::new()
            .route(
                "/ok/models",
                get(|| async {
                    Json(json!({ "data": [{ "id": "Asr" }, { "id": "Furen-std" }] }))
                }),
            )
            .route(
                "/html/models",
                get(|| async {
                    (
                        StatusCode::OK,
                        [(CONTENT_TYPE, "text/html")],
                        "<!doctype html><html><body>502 Bad Gateway</body></html>",
                    )
                }),
            );

        let mock_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mock_port = mock_listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            let _ = axum::serve(mock_listener, mock_upstream).await;
        });

        let ok_bridge = start_embedded_bridge(BridgeConfig {
            models_url: format!("http://127.0.0.1:{mock_port}/ok/models"),
            ..BridgeConfig::default()
        })
        .await
        .unwrap();

        let client = reqwest::Client::new();
        // Missing auth -> 401 JSON
        let unauth = client
            .get(format!("{ok_bridge}/v1/models"))
            .header(ORIGIN, "http://tauri.localhost")
            .send()
            .await
            .unwrap();
        assert_eq!(unauth.status(), StatusCode::UNAUTHORIZED);

        // Valid auth -> 200 JSON with CORS
        let ok_resp = client
            .get(format!("{ok_bridge}/v1/models"))
            .header(ORIGIN, "http://tauri.localhost")
            .header(AUTHORIZATION, "Bearer sk-valid")
            .send()
            .await
            .unwrap();
        assert_eq!(ok_resp.status(), StatusCode::OK);
        assert_eq!(
            ok_resp.headers().get("access-control-allow-origin").unwrap(),
            "http://tauri.localhost"
        );
        let ok_json: Value = ok_resp.json().await.unwrap();
        assert_eq!(ok_json["data"][0]["id"], "Asr");

        // Upstream HTML -> 502 safe JSON error (never raw HTML)
        let html_bridge = start_embedded_bridge(BridgeConfig {
            models_url: format!("http://127.0.0.1:{mock_port}/html/models"),
            ..BridgeConfig::default()
        })
        .await
        .unwrap();
        let html_resp = client
            .get(format!("{html_bridge}/v1/models"))
            .header(ORIGIN, "http://tauri.localhost")
            .header(AUTHORIZATION, "Bearer sk-valid")
            .send()
            .await
            .unwrap();
        assert_eq!(html_resp.status(), StatusCode::BAD_GATEWAY);
        let html_json: Value = html_resp.json().await.unwrap();
        assert!(html_json["error"]["message"]
            .as_str()
            .unwrap()
            .contains("隱藏原始 HTML"));
    }

    #[test]
    fn filters_out_non_chat_models_and_keeps_latest_llms() {
        let all: Vec<String> = [
            "Asr",
            "Speaker",
            "Embedding",
            "Pic-large",
            "Furen-reranker",
            "Furen-coder",
            "Furen-std",
            "Furen-omni",
            "Pic-small",
            "Furen-max",
            "Furen-large",
            "Nkust",
            "Furen-agent",
        ]
        .into_iter()
        .map(String::from)
        .collect();

        let filtered = filter_selectable_llm_model_ids(&all);
        assert_eq!(
            filtered,
            vec![
                "Furen-coder",
                "Furen-std",
                "Furen-omni",
                "Furen-max",
                "Furen-large",
                "Nkust",
                "Furen-agent",
            ]
        );
        assert!(is_non_chat_model_id("Asr"));
        assert!(is_non_chat_model_id("Speaker"));
        assert!(is_non_chat_model_id("Embedding"));
        assert!(is_non_chat_model_id("Furen-reranker"));
        assert!(is_non_chat_model_id("Pic-large"));
        assert!(is_non_chat_model_id("Pic-small"));
        assert!(!is_non_chat_model_id("Furen-agent"));
        assert_eq!(DEFAULT_FAST_MODEL, "Furen-omni");
        assert_eq!(DEFAULT_SUMMARY_MODEL, "Furen-std");
    }
}
