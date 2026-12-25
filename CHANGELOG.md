# 更新紀錄 Changelog

每次發布新版前，在最上方新增一節，標題格式 `## vX.Y.Z`，release 說明會自動帶入該節內容。

## v2.0.1

- **AI 筆記管線三階段重構與逐字稿品質升級**：
  - 雙端 Bridge（Web `local/iai-bridge.mjs` + 桌面 Rust `src-tauri/src/bridge.rs`）導入前導取樣，自動以第 1 段音檔辨識學科領域與 15–20 個核心術語組成 ≤ 150 tokens 繁體中文 `initial_prompt` 餵給後續分段，並於步驟 4 提供選填「課程名稱／關鍵字」輸入框。
  - 補齊階段一並行「逐字稿諧音修復、標點補全與繁體中文統一」，同步將 `opencc-js/cn2t` 繁簡映射移植至 Rust（`src-tauri/src/zh_convert.rs`），確保 Web 與桌面端匯出的逐字稿皆為繁體中文且具完整標點。
  - 重構階段二為自適應結構化 JSON 講義輸出（導論課自動省略無關考題與總整理表，禁止「其他補充說明」「非謬誤」「非虛構」與反推杜撰英文全名，無法判斷僅標註 `（原音待確認）`），並加入階段三輕量終端術語檢核。
- **Tauri 安全加固與 CI/CD 修正**：
  - `src-tauri/tauri.conf.json` 補上嚴格 CSP 白名單；`src-tauri/capabilities/default.json` 移除前端任意 `ffmpeg` shell 執行權限，改以 Rust 受控 Tauri command（硬編碼參數 + 路徑遍歷與副檔名白名單檢查）；強化 Markdown 連結協定防 XSS。
  - `.github/workflows/release-desktop.yml` 全數釘死 40 碼 Actions Commit SHA、缺少簽章金鑰改為直接中止失敗、並以單引號 heredoc 修復 Release Notes 反引號吃檔名問題。
- **前端 UI/UX 優化**：步驟 3、4 底部主要按鈕固定（`position: sticky; bottom: 0`）；結果頁目錄改為固定側欄並修正捲動偏移；進度條細分為 6 個真實子步驟並顯示已耗時與預估剩餘時間；首頁復原檔選擇器全面中文化。
- **清理殘留 Electron 與文件同步**：移除 `electron/` 目錄與 `package.json` 內殘留 `electron-builder` 設定、改寫 `tests/updater.test.mjs` 驗證 Tauri v2 `latest.json` 與安全設定、中英文 README 同步實際安裝包大小（Windows ~5.09 MB、macOS ~7.22 MB、Linux deb ~6.01 MB、AppImage ~85.8 MB、APK ~174 KB）。

## v2.0.0

- **桌面端架構全面遷移至 Tauri v2**：移除 Electron、Chromium 與內嵌 Node.js Runtime，改用系統原生 WebView 搭配純 Rust 後端（`axum` + `tokio` + `reqwest`）
- **極致瘦身（導入精簡 Audio-only FFmpeg Sidecar）**：僅保留 `.mp3` / `.m4a` / `.wav` 轉單聲道 16 kHz MP3 分段所需之音訊編解碼器並搭配 CI 快取，大幅縮減安裝包體積至約 15–25 MB 區間
- **純 Rust 橋接器與對照測試**：完整移植 ASR 退化清洗、分段重疊合併、心跳保活、並發去重、`enable_thinking: false` 鎖定、金鑰去敏與首次啟動捷徑精靈，並補齊 `cargo test` 單元測試（與原 121 項 JS 測試雙軌驗證）
- **升級提醒（Breaking Change）**：桌面版自動更新改用 Tauri v2 官方 minisign 簽章機制（`latest.json`）；**舊版 `v1.x`（Electron）使用者需手動下載安裝一次 `v2.0.0`**，之後 `v2.x` 即可一鍵自動更新
- **非桌面端零影響**：`android/` 專案與 Ubuntu 網頁伺服器（`vinext` + `local/*.mjs` + `study-notes-*.service`）完全保持相容運作
- **雙語 README 全面改版**：重新設計 `README.md` 與 `README.en.md`，導入 Hero 主視覺、深淺色預覽圖預留位、多平台下載矩陣、Mermaid 架構圖與折疊式伺服器部署指南

## v1.3.3

- 安全性強化：CI workflow 改以 `env:` 傳遞 Release Tag（避免 shell 注入）、錨定 `CHANGELOG.md` 擷取比對（防止 `v1.3.2` 誤命中 `v1.3.20`），並於缺少 Android 正式簽章 Secrets 時直接中止建置
- 打包體積精簡：移除 `package.json` 中未實際建置的 macOS `x64` 目標，並將 CLI 工具 `shadcn` 移至 `devDependencies` 減少 `app.asar` 體積
- 結果頁目錄修復與折疊優化：改用 Markdown AST 與標題文字對齊錨點 ID（避免特殊格式標題跳錯段落），長筆記目錄新增最大高度限制與展開／收合切換按鈕
- 短錄音防擴寫強化：短逐字稿加入嚴格防延伸指令，降低補造未提及公式、單位換算與自創考題的情況
- 中英文 README 擴充完整必備環境安裝指南與 6 步驟操作教學

## v1.3.2

- Android 改用固定簽章（GitHub Secrets），之後版本可直接覆蓋升級
- 處理進度加上預估時間提示
- 筆記結果頁新增目錄，方便跳讀長筆記
- 中英文使用說明同步更新

## v1.3.1

- 自動更新器下載後驗證 SHA-256，隨附 SHA256SUMS.txt
- Android WebView 安全性強化
- 檔案大小上限文案統一為 100 MB
- 移除未使用依賴，安裝包變小
