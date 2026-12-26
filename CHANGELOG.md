# 更新紀錄 Changelog

每次發布新版前，在最上方新增一節，標題格式 `## vX.Y.Z`，release 說明會自動帶入該節內容。

## v2.0.1

- **AI 筆記管線精簡重構與逐字稿品質升級**：
  - **前導取樣自動 `initial_prompt`**：雙端 Bridge（Web `local/iai-bridge.mjs` + 桌面 Rust `src-tauri/src/bridge.rs`）以第 1 段音檔辨識學科領域與 15–20 個高頻核心術語，組成 ≤ 150 tokens 繁體中文 `initial_prompt` 餵給後續分段，並於步驟 4 提供選填「課程名稱／關鍵字」輸入框。
  - **階段一逐字稿靜默修復與高可用容錯**：並行補全中文標點、統一繁體中文並依學科脈絡修復諧音錯字；新增 `504`／連線逾時重試、遇 `429` 自動將全域並發從 `3` 降速為 `1`（串行退避），以及單段重試用盡後安全回退為「繁體轉換＋標點正規化原文」不中斷整批作業（保留 `401` 與 `budget_exceeded` 即時暫停）。
  - **Rust 端完整 OpenCC 一對多詞組表**：將 `opencc-js/cn2t` 完整兩段式詞組表（10,475 條多字詞組＋首字索引最長詞優先匹配）導入 `src-tauri/src/zh_convert.rs`，確保桌面端與 Web 端匯出逐字稿 100% 繁體一致。
  - **回歸純淨、低提示詞負擔的階段二講義生成**：移除額外的階段三 LLM 術語檢核、單堂課錯詞硬編碼消毒器與 `（原音待確認）` 後設標註，改採簡短、正面、無矛盾的課程助教提示詞——依錄音實況自適應分節（導論課不硬塞考題或罐頭表）、忠實保留具體數值與行政資訊、自然補齊標準定義、極少數破損片段順暢略過，避免跨科誤殺（如經濟學正常討論 GDP）並縮短生成延遲。
- **Tauri 安全加固與 CI/CD 保護守衛**：
  - `src-tauri/tauri.conf.json` 補上嚴格 CSP 白名單（含 `connect-src` `blob:` 支援）；`src-tauri/capabilities/default.json` 移除前端任意 `ffmpeg` shell 執行權限，改由 Rust 受控 Tauri command 執行（硬編碼音訊參數＋路徑與副檔名白名單）；強化 Markdown 連結協定防 XSS。
  - `.github/workflows/release-desktop.yml` 全數釘死 40 碼 Actions Commit SHA、缺少簽章金鑰直接失敗、以單引號 heredoc 修復 Release Notes 反引號吃檔名問題，並移除 `workflow_dispatch` 預設 `tag_name`、新增 `publish_release`（預設 `false`）安全守衛，確保測試分支手動建置不會覆寫正式版 Release 與 `latest.json`。
- **前端 UI/UX 優化與版本一致性**：
  - 步驟 3、4 底部主要按鈕固定（`position: sticky; bottom: 0`）；結果頁目錄改為固定側欄並修正跳轉偏移；進度條精簡為 5 個真實子步驟（音檔處理 → 學科取樣 → 語音轉錄 → 逐字稿校對與繁體轉換 → 生成完整講義）並顯示已耗時與預估剩餘時間；首頁復原檔選擇器中文化；頁尾同步顯示目前版本號（`v2.0.1`）。
- **清理殘留 Electron 與文件同步**：移除 `electron/` 目錄與 `package.json` 內殘留 `electron-builder` 設定、更新 `tests/updater.test.mjs`、`TEST_REPORT.md` 與雙語 README 安裝包體積說明，同步全專案版本號至 `2.0.1`。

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
