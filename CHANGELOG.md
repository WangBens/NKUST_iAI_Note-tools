# 更新紀錄 Changelog

每次發布新版前，在最上方新增一節，標題格式 `## vX.Y.Z`，release 說明會自動帶入該節內容。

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
