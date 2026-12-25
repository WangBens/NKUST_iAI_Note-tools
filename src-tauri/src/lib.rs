pub mod asr_clean;
pub mod bridge;
pub mod ffmpeg;
mod shortcut;
pub mod zh_convert;

use bridge::{start_embedded_bridge, BridgeConfig};
use std::sync::Mutex;
use tauri::{Manager, State};

struct BridgeUrlState(Mutex<String>);

#[tauri::command]
fn get_bridge_url(state: State<'_, BridgeUrlState>) -> String {
    state.0.lock().map(|g| g.clone()).unwrap_or_default()
}

#[tauri::command]
fn get_app_version(app: tauri::AppHandle) -> String {
    app.package_info().version.to_string()
}

#[tauri::command]
async fn segment_audio_file(input_path: String, output_dir: String) -> Result<Vec<String>, String> {
    ffmpeg::segment_audio_controlled(&input_path, &output_dir).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(BridgeUrlState(Mutex::new(String::new())))
        .invoke_handler(tauri::generate_handler![
            get_bridge_url,
            get_app_version,
            segment_audio_file
        ])
        .setup(|app| {
            let bridge_url = tauri::async_runtime::block_on(start_embedded_bridge(
                BridgeConfig::default(),
            ))
            .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;

            if let Ok(mut guard) = app.state::<BridgeUrlState>().0.lock() {
                *guard = bridge_url;
            }

            let handle = app.handle().clone();
            shortcut::prompt_shortcut_on_first_run(handle);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running NKUST iAI Note Tools");
}
