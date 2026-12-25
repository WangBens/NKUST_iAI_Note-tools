use std::path::{Component, Path, PathBuf};
use std::time::Duration;
use tokio::process::Command;
use tokio::time::timeout;

pub const SEGMENT_SECONDS: u64 = 180;
pub const FFMPEG_TIMEOUT_SECS: u64 = 900;

const ALLOWED_MEDIA_EXTENSIONS: &[&str] = &[
    "mp3", "m4a", "wav", "flac", "ogg", "mp4", "webm", "mkv", "mov",
];

pub fn safe_extension(name: &str) -> &'static str {
    let lower = Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase());
    match lower.as_deref() {
        Some("mp3") => ".mp3",
        Some("m4a") => ".m4a",
        Some("wav") => ".wav",
        Some("flac") => ".flac",
        Some("ogg") => ".ogg",
        Some("mp4") => ".mp4",
        Some("webm") => ".webm",
        Some("mkv") => ".mkv",
        Some("mov") => ".mov",
        _ => ".audio",
    }
}

fn check_safe_path_chars(raw: &str) -> Result<(), String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("路徑不可為空白。".to_string());
    }
    if trimmed.starts_with('-') {
        return Err("禁止傳入以連字號開頭的參數或非法路徑。".to_string());
    }
    if trimmed.chars().any(|c| c == '\0' || c.is_control()) {
        return Err("路徑包含非法的控制字元。".to_string());
    }
    if trimmed.contains(" -") || trimmed.contains(';') || trimmed.contains('|') || trimmed.contains('&') {
        return Err("路徑不可夾帶額外命令或參數。".to_string());
    }
    let path = Path::new(trimmed);
    for comp in path.components() {
        if matches!(comp, Component::ParentDir) {
            return Err("不允許包含上層目錄遍歷（..）的路徑。".to_string());
        }
    }
    Ok(())
}

/// Strictly validates a user-provided input media path before invoking FFmpeg:
/// - Rejects flag injection, shell metacharacters, control chars, and `..` traversal
/// - Requires an existing regular file with a whitelisted audio/media extension
pub fn validate_media_input_path(raw_path: &str) -> Result<PathBuf, String> {
    check_safe_path_chars(raw_path)?;
    let path = PathBuf::from(raw_path.trim());
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if !ALLOWED_MEDIA_EXTENSIONS.contains(&ext.as_str()) {
        return Err(format!(
            "不支援的媒體副檔名「.{ext}」，僅允許音訊／影音白名單格式。"
        ));
    }
    let canonical = std::fs::canonicalize(&path)
        .map_err(|_| "找不到指定的輸入媒體檔案或無讀取權限。".to_string())?;
    if !canonical.is_file() {
        return Err("輸入路徑必須是有效的單一檔案。".to_string());
    }
    Ok(canonical)
}

/// Validates an output directory path for controlled audio segmentation.
pub fn validate_output_dir(raw_dir: &str) -> Result<PathBuf, String> {
    check_safe_path_chars(raw_dir)?;
    let path = PathBuf::from(raw_dir.trim());
    let canonical = std::fs::canonicalize(&path)
        .map_err(|_| "找不到指定的輸出資料夾。".to_string())?;
    if !canonical.is_dir() {
        return Err("輸出路徑必須是有效的資料夾。".to_string());
    }
    Ok(canonical)
}

/// Builds the exact audio-only FFmpeg segmentation arguments matching `local/iai-bridge.mjs`.
/// All codec/filter flags are strictly hardcoded in Rust (zero caller-supplied CLI flags).
pub fn build_ffmpeg_args(input_path: &Path, output_pattern: &Path, segment_seconds: u64) -> Vec<String> {
    vec![
        "-hide_banner".to_string(),
        "-nostdin".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
        "-i".to_string(),
        input_path.to_string_lossy().to_string(),
        "-map".to_string(),
        "0:a:0".to_string(),
        "-vn".to_string(),
        "-ac".to_string(),
        "1".to_string(),
        "-ar".to_string(),
        "16000".to_string(),
        "-c:a".to_string(),
        "libmp3lame".to_string(),
        "-b:a".to_string(),
        "32k".to_string(),
        "-f".to_string(),
        "segment".to_string(),
        "-segment_time".to_string(),
        segment_seconds.to_string(),
        "-reset_timestamps".to_string(),
        "1".to_string(),
        output_pattern.to_string_lossy().to_string(),
    ]
}

/// Resolves the bundled audio-only FFmpeg sidecar binary (or `FFMPEG_BIN` override).
pub fn resolve_ffmpeg_binary() -> Option<PathBuf> {
    if let Ok(env_bin) = std::env::var("FFMPEG_BIN") {
        let p = PathBuf::from(env_bin.trim());
        if p.is_file() {
            return Some(p);
        }
    }

    let exe_name = if cfg!(target_os = "windows") {
        "ffmpeg.exe"
    } else {
        "ffmpeg"
    };

    if let Ok(current_exe) = std::env::current_exe() {
        if let Some(dir) = current_exe.parent() {
            let direct = dir.join(exe_name);
            if direct.is_file() {
                return Some(direct);
            }
            if let Ok(entries) = std::fs::read_dir(dir) {
                for entry in entries.flatten() {
                    let fname = entry.file_name().to_string_lossy().to_string();
                    if fname.starts_with("ffmpeg-") && entry.path().is_file() {
                        return Some(entry.path());
                    }
                }
            }
            let binaries_dir = dir.join("binaries");
            if let Ok(entries) = std::fs::read_dir(&binaries_dir) {
                for entry in entries.flatten() {
                    let fname = entry.file_name().to_string_lossy().to_string();
                    if (fname == exe_name || fname.starts_with("ffmpeg-")) && entry.path().is_file()
                    {
                        return Some(entry.path());
                    }
                }
            }
        }
    }

    let manifest_binaries = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("binaries");
    if let Ok(entries) = std::fs::read_dir(&manifest_binaries) {
        for entry in entries.flatten() {
            let fname = entry.file_name().to_string_lossy().to_string();
            if (fname == exe_name || fname.starts_with("ffmpeg-")) && entry.path().is_file() {
                return Some(entry.path());
            }
        }
    }

    None
}

pub async fn run_ffmpeg_segment(
    ffmpeg_bin: &Path,
    input_path: &Path,
    output_pattern: &Path,
) -> Result<(), String> {
    let args = build_ffmpeg_args(input_path, output_pattern, SEGMENT_SECONDS);
    let mut cmd = Command::new(ffmpeg_bin);
    cmd.args(&args)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::piped());

    #[cfg(target_os = "windows")]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let output = timeout(Duration::from_secs(FFMPEG_TIMEOUT_SECS), cmd.output())
        .await
        .map_err(|_| "錄音轉碼逾時，請確認音檔未損毀後重試。".to_string())?
        .map_err(|e| format!("無法啟動本機音訊轉碼器：{e}"))?;

    if output.status.success() {
        Ok(())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let msg = stderr.trim();
        let detail = if msg.is_empty() {
            format!("ffmpeg {:?}", output.status.code())
        } else {
            msg.chars().rev().take(800).collect::<String>().chars().rev().collect()
        };
        Err(format!("錄音轉碼失敗：{detail}"))
    }
}

/// Controlled Tauri command backend: strictly validates input media path & output
/// directory, then runs hardcoded audio-only FFmpeg segmentation.
pub async fn segment_audio_controlled(
    input_path: &str,
    output_dir: &str,
) -> Result<Vec<String>, String> {
    let valid_input = validate_media_input_path(input_path)?;
    let valid_out_dir = validate_output_dir(output_dir)?;
    let ffmpeg_bin = resolve_ffmpeg_binary()
        .ok_or_else(|| "找不到內建音訊轉碼器（ffmpeg），請重新安裝應用程式。".to_string())?;
    let output_pattern = valid_out_dir.join("segment-%03d.mp3");
    run_ffmpeg_segment(&ffmpeg_bin, &valid_input, &output_pattern).await?;

    let mut segments: Vec<String> = std::fs::read_dir(&valid_out_dir)
        .map_err(|e| format!("讀取分段輸出失敗：{e}"))?
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .map(|n| n.starts_with("segment-") && n.ends_with(".mp3"))
                .unwrap_or(false)
        })
        .map(|p| p.to_string_lossy().to_string())
        .collect();
    segments.sort();
    Ok(segments)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn safe_extension_whitelists_audio_types() {
        assert_eq!(safe_extension("lecture.MP3"), ".mp3");
        assert_eq!(safe_extension("class.m4a"), ".m4a");
        assert_eq!(safe_extension("rec.wav"), ".wav");
        assert_eq!(safe_extension("weird.exe"), ".audio");
    }

    #[test]
    fn builds_exact_audio_only_ffmpeg_args() {
        let args = build_ffmpeg_args(
            Path::new("in.m4a"),
            Path::new("segment-%03d.mp3"),
            180,
        );
        assert!(args.contains(&"-vn".to_string()));
        assert!(args.contains(&"libmp3lame".to_string()));
        assert!(args.contains(&"16000".to_string()));
        assert!(args.contains(&"32k".to_string()));
        assert!(args.contains(&"segment".to_string()));
        assert!(args.contains(&"180".to_string()));
    }

    #[test]
    fn rejects_invalid_paths_unsupported_extensions_and_argument_injection() {
        // Flag injection / extra arguments
        assert!(validate_media_input_path("-i evil.mp3").is_err());
        assert!(validate_media_input_path("--version").is_err());
        assert!(validate_media_input_path("lecture.mp3 -vf scale=1:1").is_err());
        assert!(validate_media_input_path("lecture.mp3; calc.exe").is_err());
        assert!(validate_media_input_path("lecture.mp3\0.wav").is_err());

        // Path traversal
        assert!(validate_media_input_path("../secret/audio.mp3").is_err());
        assert!(validate_output_dir("../../tmp").is_err());

        // Unsupported extensions (even if the file actually exists)
        let dir = TempDir::new().unwrap();
        let exe_file = dir.path().join("malware.exe");
        std::fs::write(&exe_file, b"MZ").unwrap();
        assert!(validate_media_input_path(exe_file.to_str().unwrap()).is_err());

        let sh_file = dir.path().join("script.sh");
        std::fs::write(&sh_file, b"echo hi").unwrap();
        assert!(validate_media_input_path(sh_file.to_str().unwrap()).is_err());

        // Valid whitelisted audio file succeeds
        let wav_file = dir.path().join("lecture.wav");
        std::fs::write(&wav_file, b"RIFF").unwrap();
        assert!(validate_media_input_path(wav_file.to_str().unwrap()).is_ok());
        assert!(validate_output_dir(dir.path().to_str().unwrap()).is_ok());
    }
}
