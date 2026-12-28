# 高科 iAI 錄音學習助手測試報告（v2.0.1）

更新日期：2026-12-28（Asia/Taipei）  
對應版本：`v2.0.1`（分支 `test/v2.0.1-pipeline-security-ux`）

## v2.0.1 自動化與靜態檢查總覽

| 項目 | 結果 | 驗證內容 |
| --- | --- | --- |
| TypeScript (`tsc --noEmit`) | 通過 | 0 errors（含前端讀取 `package.json` 版本號與 5 步驟狀態型別） |
| 程式碼格式 (`oxfmt --check`) | 通過 | 本次異動檔案全數符合 `.oxfmtrc.json` |
| 靜態檢查 (`oxlint`) | 無新增錯誤 | 本次新增程式碼 0 warnings / 0 errors（全倉維持既有 38 筆 legacy 規則提示，無增加） |
| JS/TS 單元與整合測試 (`pnpm run test`) | **130 / 130 通過** | 涵蓋 10 份測試檔：最新高科 iAI 模型清單與非對話模型過濾（含 `Furen-agent`、`Furen-omni`／`Furen-std` 分工）、純淨 5 步驟管線與空章節／不適用廢話清理、短逐字稿數值單位保護、`s2twp` 台灣術語轉換、階段一 `429` 並發降速（`3 → 1`）與 `504`／逾時單段回退、Tauri CSP／更新簽章與 `workflow_dispatch` 安全守衛 |
| Rust 檢查與測試 (`cargo check` / `cargo test`) | **18 / 18 通過** | 涵蓋純 Rust Bridge、非對話模型過濾、FFmpeg 參數白名單與防注入測試、完整 OpenCC `s2twp` 台灣術語與一對多詞組表（`二極體`、`電晶體`、`軟體`、`複數`、`複習`、`回覆`、`關係`、`聯絡`、`頭髮`、`乾燥`、`公里`、`一隻`、`手錶`、`麵條` 與 Web 端一致）與 `initial_prompt` 建構 |
| Web 正式建置 (`pnpm run build`) | 通過 | `vinext build` 五階段全數完成 |
| Desktop 桌面前端建置 (`pnpm run build:desktop`) | 通過 | `vite.desktop.config.ts` 打包完成（`dist-desktop/`） |
| CI Workflow YAML 驗證 (`yaml.safe_load`) | 通過 | `.github/workflows/release-desktop.yml` 語法合法；確認 `workflow_dispatch` 無預設 `tag_name`、`publish_release` 預設 `false`、且 `publish-release` job 受 `if:` 條件保護 |
| Windows Rust Release 執行檔體積 | `6.20 MB` | 導入 10,475 條 OpenCC 多字詞組（`zh_phrases_cn2tw.txt` 210 KB）後實測 `nkust-iai-note-tools.exe` 為 `6,496,768` bytes，無體積膨脹 |

## v2.0.1 核心回歸測試覆蓋

1. **純淨 5 步驟 AI 筆記管線（`tests/direct-study.test.mjs`）**：
   - 驗證階段二提示詞精簡無矛盾，不含 `原音待確認`、`待確認` 或單堂課錯詞硬編碼；導論課與純 Markdown 自適應輸出不會被強塞罐頭總整理表或虛構考題。
   - 驗證經濟學課程正常講述 `GDP`（國內生產毛額）不會被誤改或誤殺；具體數值參數（如 `10V`、`5Ω`、`2A`）與評分／行政提醒忠實保留；已移除額外階段三 LLM 術語檢核（正常長度錄音僅 1 次講義生成呼叫、不發送 `verifying` 階段）。
2. **階段一並發降速與容錯（`tests/study-notes.test.mjs`）**：
   - 驗證 `executeChatWithRetry` 對 `504`、暫時性連線逾時（`ETIMEDOUT`）與 `429` 自動重試，且對 `401` 與 `budget_exceeded` 立即中止不重試。
   - 驗證階段一遇 `429` 動態將全域並發從 `3` 降速為 `1`；單段 `504`／逾時在重試用盡後安全回退為「繁體轉換＋標點正規化原文」並保留警告於復原檔，不中斷整批任務。
3. **跨端繁體轉換與安全加固（`src-tauri/src/zh_convert.rs`、`src-tauri/src/ffmpeg.rs`、`tests/updater.test.mjs`）**：
   - 驗證 Rust 端首字索引最長詞優先匹配與 Web 端 `opencc-js/cn2t` 一致且保留程式碼區塊。
   - 驗證 Tauri `ffmpeg` 拒絕非法路徑、不支援副檔名與參數注入；Tauri CSP 啟用明確白名單並包含 `connect-src blob:`；`package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` 版本號皆對齊 `2.0.1`。

---

## 歷史基準紀錄（v1.0 DEMO 端到端與正式高科 iAI 驗收）

原始測試日期：2026-09-08～2026-09-09（Asia/Taipei）

- 針對 `工程數學9-8_1_錄音重點.md`（單字最長連續 176 次、片語區塊 864 字元），清理器將檔案由 9,583 字元降為 6,638 字元，長字元與片語循環皆為 0，三次自然口語重複仍保留。
- 以授權之真實 API Key 與 `工程數學9-8_1.m4a`（14.9 MB）完成正式驗收：本機 FFmpeg 轉碼分段並通過高科 iAI `Asr` 與 `Furen-std` 生成完整繁體中文重點，完成後自動清理暫存目錄，且 API Key 不落盤、不寫入復原檔或輸出檔。
- 備註：目前單一錄音檔支援上限已提升為 **100 MB**，並由本機／伺服器橋接自動分段送交高科 iAI 轉錄；API Key 切勿提交至版本控制或測試報告。
