use std::path::{Path, PathBuf};
use std::time::Duration;
use tokio::process::Command;
use tokio::time::timeout;

pub const SEGMENT_SECONDS: u64 = 180;
pub const FFMPEG_TIMEOUT_SECS: u64 = 900;

pub fn safe_extension(name: &str) -> &'static str {
    let lower = Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase());
    match lower.as_deref() {
        Some("mp3") => ".mp3",
        Some("m4a") => ".m4a",
        Some("wav") => ".wav",
        _ => ".audio",
    }
}

/// Builds the exact audio-only FFmpeg segmentation arguments matching `local/iai-bridge.mjs`.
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
            // Production Tauri sidecar sits directly next to the main executable.
            let direct = dir.join(exe_name);
            if direct.is_file() {
                return Some(direct);
            }
            // Dev mode sidecar inside `src-tauri/binaries/ffmpeg-<triple>`
            if let Ok(entries) = std::fs::read_dir(dir) {
                for entry in entries.flatten() {
                    let fname = entry.file_name().to_string_lossy().to_string();
                    if fname.starts_with("ffmpeg-") && entry.path().is_file() {
                        return Some(entry.path());
                    }
                }
            }
            // macOS bundle Resources or Contents/MacOS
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

    // Fallback during `cargo test` / `tauri dev` pointing at `src-tauri/binaries/`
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

#[cfg(test)]
mod tests {
    use super::*;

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
}
