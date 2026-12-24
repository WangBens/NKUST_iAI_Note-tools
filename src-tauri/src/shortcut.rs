use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

const APP_SHORTCUT_NAME: &str = "NKUST iAI Note Tools";

#[derive(Serialize, Deserialize)]
struct ShortcutState {
    prompted: bool,
    choice: String,
    shortcut_path: String,
    ok: bool,
}

fn get_app_target_path() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    #[cfg(target_os = "macos")]
    {
        let s = exe.to_string_lossy();
        if let Some(idx) = s.find(".app/") {
            return Some(PathBuf::from(&s[..idx + 4]));
        }
    }
    Some(exe)
}

fn get_install_folder() -> Option<PathBuf> {
    let target = get_app_target_path()?;
    target.parent().map(|p| p.to_path_buf())
}

fn create_platform_shortcut(target_dir: &Path) -> (bool, PathBuf) {
    let Some(exec_target) = get_app_target_path() else {
        return (false, target_dir.to_path_buf());
    };
    let _ = fs::create_dir_all(target_dir);

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let shortcut_path = target_dir.join(format!("{APP_SHORTCUT_NAME}.lnk"));
        let esc = |p: &Path| p.to_string_lossy().replace('\'', "''");
        let work_dir = exec_target.parent().unwrap_or(target_dir);
        let ps_script = format!(
            "$ws = New-Object -ComObject WScript.Shell; \
             $s = $ws.CreateShortcut('{}'); \
             $s.TargetPath = '{}'; \
             $s.WorkingDirectory = '{}'; \
             $s.Description = '知音筆記｜高科 iAI 課堂錄音轉學習講義工具'; \
             $s.Save()",
            esc(&shortcut_path),
            esc(&exec_target),
            esc(work_dir)
        );
        let ok = std::process::Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", &ps_script])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        return (ok, shortcut_path);
    }

    #[cfg(target_os = "macos")]
    {
        let mut link_path = target_dir.join(format!("{APP_SHORTCUT_NAME}.app"));
        if link_path == exec_target {
            link_path = target_dir.join(format!("{APP_SHORTCUT_NAME} 捷徑.app"));
        }
        let _ = fs::remove_file(&link_path);
        let ok = std::os::unix::fs::symlink(&exec_target, &link_path).is_ok();
        return (ok, link_path);
    }

    #[cfg(target_os = "linux")]
    {
        use std::os::unix::fs::PermissionsExt;
        let desktop_file = target_dir.join("NKUST-iAI-Note-Tools.desktop");
        let entry = format!(
            "[Desktop Entry]\nType=Application\nName={APP_SHORTCUT_NAME}\nComment=NKUST iAI Lecture Audio to Study Notes Tool\nExec=\"{}\" %U\nTerminal=false\nCategories=Education;Utility;\n",
            exec_target.to_string_lossy()
        );
        let ok = fs::write(&desktop_file, entry).is_ok()
            && fs::set_permissions(&desktop_file, fs::Permissions::from_mode(0o755)).is_ok();
        return (ok, desktop_file);
    }
}

pub fn prompt_shortcut_on_first_run(app: AppHandle) {
    // Only prompt in packaged builds unless explicitly forced
    if cfg!(debug_assertions) && std::env::var("FORCE_SHORTCUT_PROMPT").ok().as_deref() != Some("1")
    {
        return;
    }

    let Ok(app_data_dir) = app.path().app_data_dir() else {
        return;
    };
    let state_path = app_data_dir.join("shortcut-prompt-v1.json");
    if let Ok(content) = fs::read_to_string(&state_path) {
        if let Ok(saved) = serde_json::from_str::<ShortcutState>(&content) {
            if saved.prompted {
                return;
            }
        }
    }

    let app_clone = app.clone();
    app.dialog()
        .message(
            "是否要在桌面建立「知音筆記（NKUST iAI Note Tools）」捷徑？\n\n\
             • 選擇「是」：將捷徑新增至您的桌面。\n\
             • 選擇「否」：將捷徑新增至您安裝此程式的資料夾中。\n\n\
             Create a shortcut on your Desktop? (Selecting 'No' places it in the installation folder.)",
        )
        .title("建立捷徑｜Create Shortcut")
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "是 (建立於桌面)".to_string(),
            "否 (建立於安裝資料夾)".to_string(),
        ))
        .show(move |create_on_desktop| {
            let target_dir = if create_on_desktop {
                dirs::desktop_dir().or_else(get_install_folder)
            } else {
                get_install_folder().or_else(dirs::desktop_dir)
            };
            if let Some(dir) = target_dir {
                let (ok, path) = create_platform_shortcut(&dir);
                if let Ok(data_dir) = app_clone.path().app_data_dir() {
                    let _ = fs::create_dir_all(&data_dir);
                    let state = ShortcutState {
                        prompted: true,
                        choice: if create_on_desktop {
                            "desktop".to_string()
                        } else {
                            "installDir".to_string()
                        },
                        shortcut_path: path.to_string_lossy().to_string(),
                        ok,
                    };
                    if let Ok(json) = serde_json::to_string_pretty(&state) {
                        let _ = fs::write(data_dir.join("shortcut-prompt-v1.json"), json);
                    }
                }
            }
        });
}
