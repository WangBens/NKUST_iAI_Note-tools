<div align="center">

<img src="public/icon.png" width="110" alt="NKUST iAI Note Tools Logo" />

# 知音筆記｜NKUST iAI Note Tools

**如果老師上課允許錄音，就用學校提供的 AI 模型，把整堂課整理成一份真正好讀的結構化學習講義。**

[繁體中文](./README.md) • [English](./README.en.md) • [下載最新版本](https://github.com/WangBens/NKUST_iAI_Note-tools/releases/latest) • [更新日誌](./CHANGELOG.md) • [測試報告](./TEST_REPORT.md)

<p>
  <a href="https://github.com/WangBens/NKUST_iAI_Note-tools/releases/latest">
    <img src="https://img.shields.io/github/v/release/WangBens/NKUST_iAI_Note-tools?style=flat-square&color=6750a4" alt="GitHub Release" />
  </a>
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Android-2b7a78?style=flat-square" alt="Supported Platforms" />
  <img src="https://img.shields.io/badge/Desktop-Tauri%20v2%20%2B%20Rust-f97316?style=flat-square" alt="Tauri v2 + Rust" />
  <img src="https://img.shields.io/badge/Frontend-React%2019%20%2B%20KaTeX-0ea5e9?style=flat-square" alt="React 19 + KaTeX" />
  <a href="https://github.com/WangBens/NKUST_iAI_Note-tools/actions/workflows/release-desktop.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/WangBens/NKUST_iAI_Note-tools/release-desktop.yml?style=flat-square&label=Release%20CI" alt="Release CI" />
  </a>
  <a href="./LICENSE">
    <img src="https://img.shields.io/badge/License-MIT-10b981?style=flat-square" alt="MIT License" />
  </a>
</p>

</div>

---

## 🖼️ 介面預覽

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/preview-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/images/preview-light.png" />
    <img alt="NKUST iAI Note Tools Preview" src="docs/images/preview-light.png" width="880" />
  </picture>
  <br />
  <sub>支援 6 步驟引導流程、即時分段進度與預估時間、KaTeX 數學公式預覽與長筆記目錄跳轉。</sub>
</div>

> **使用倫理提醒**：請務必在授課教師明確允許錄音的前提下使用本工具，產出內容僅供個人課後學習與複習；所有音訊切段皆在本機完成，API Key 僅暫存於執行期記憶體，絕不寫入資料庫、Cookie 或復原檔。

---

## ✨ 核心特色

- **極致輕量原生桌面 App（Tauri v2 + Rust）**：自 `v2.0.0` 起移除 Chromium 與 Node.js Runtime，搭配僅含音訊編解碼器的精簡 FFmpeg Sidecar，免裝 Node.js / FFmpeg 即可開箱即用，單檔安裝包大幅瘦身（Windows 安裝版約 **5.09 MB**、macOS `.dmg` 約 **7.22 MB**、Linux `.deb` 約 **6.01 MB**、Linux `.AppImage` 約 **85.8 MB** 含 WebKitGTK、Android APK 約 **174 KB**）。
- **百 MB 大檔自動分段轉碼與 ASR 清洗**：支援最高 **100 MB** 的 `MP3` / `M4A` / `WAV`，本機自動轉為單聲道 16 kHz / 32 kbps MP3（每 3 分鐘一段）送往高科 iAI `Asr`，並自動清除語音辨識跳針迴圈與切段邊界重疊。
- **單次直出＋程式級防腦補講義引擎**：60,000 字元以內以單次請求直出五段式繁體中文 Markdown 講義，雙層鎖定關閉思考模式（`enable_thinking: false`）並透過來源數值錨定與短錄音防擴寫機制降低幻覺，保留正確英文術語與 LaTeX 公式。
- **斷點復原與零重複扣款機制**：內建並發請求去重、長連線心跳保活與 **「下載復原檔（不含 API Key）」**，網路中斷時可從斷點續跑或零 Token 匯出已完成進度。
- **跨平台簽章自動更新與結果頁目錄**：桌面版支援 Tauri v2 minisign 簽章一鍵更新與首次啟動捷徑精靈；結果頁內建可折疊 **「目錄跳轉」** 與一鍵匯出 `.md`（相容 Notion、Obsidian、HackMD）。

---

## 📦 多平台快速下載

> **從 `v1.x`（Electron）升級至 `v2.0.0`（Tauri v2）提醒**：因桌面自動更新器切換為 Tauri minisign 簽章機制，舊版 `v1.x` 使用者請手動下載安裝一次 `v2.0.0`，後續 `v2.x` 版本即可直接一鍵自動更新。

| 平台 | 架構 / 類型 | 安裝檔格式 | 實測大小與適用說明 | 下載 |
| --- | --- | --- | --- | --- |
| **Windows** | 64-bit (`x64`) | `*-setup.exe` | **約 5.09 MB** · 標準 NSIS 安裝程式，開箱即用（若遇 SmartScreen 請點「仍要執行」） | [前往下載](https://github.com/WangBens/NKUST_iAI_Note-tools/releases/latest) |
| **macOS** | Apple Silicon (`arm64`) | `*.dmg` | **約 7.22 MB** · 掛載後拖進「應用程式」（首次開啟若遇 Gatekeeper 請右鍵選「打開」） | [前往下載](https://github.com/WangBens/NKUST_iAI_Note-tools/releases/latest) |
| **Linux** | 64-bit (`x64`) | `*.deb` / `*.AppImage` | `.deb` **約 6.01 MB**（`apt install`）；`.AppImage` **約 85.8 MB**（含 WebKitGTK 通用免安裝，`chmod +x` 即可執行） | [前往下載](https://github.com/WangBens/NKUST_iAI_Note-tools/releases/latest) |
| **Android** | ARM64 / 通用 | `*-android.apk` | **約 174 KB** · 採用固定正式簽章，日後新版可直接覆蓋升級不須重新安裝 | [前往下載](https://github.com/WangBens/NKUST_iAI_Note-tools/releases/latest) |
| **自架網頁版** | Ubuntu / 區網 / iOS 瀏覽器 | 原始碼部署 | 完整保留 `vinext` + `local/` 三層服務架構，手機可「加入主畫面」使用 | [部署指南](#-進階部署與設定) |

---

## 🏗️ 系統架構與資料流

```mermaid
flowchart LR
    Audio["課堂錄音 / 音檔<br/>MP3 · M4A · WAV ≤ 100 MB"] --> UI["前端介面<br/>React 19 + KaTeX + 目錄跳轉"]
    UI -->|"桌面版：Tauri v2 Rust Bridge<br/>網頁版：Gateway → Node Bridge"| Bridge["本機橋接層<br/>CORS · 心跳保活 · 並發去重"]
    Bridge -->|"單聲道 16kHz / 32kbps<br/>每 180 秒切段"| FFmpeg["精簡 Audio-only FFmpeg<br/>Sidecar (~3–4 MB)"]
    FFmpeg -->|"分段 MP3"| Asr["高科 iAI Asr<br/>whisper 語音轉錄"]
    Asr -->|"ASR 清洗＋去重合併"| LLM["高科 iAI LLM<br/>Nkust / Furen 系列"]
    LLM -->|"來源錨定＋KaTeX 驗證"| Output["結構化學習講義<br/>Markdown (.md) 匯出"]
```

---

## 🚀 快速開始

### 一般使用者（免安裝任何開發環境）

1. **取得高科 iAI API Key**：使用校內帳號登入 [高科 iAI 平台](https://www.iai.nkust.edu.tw/)，建立並複製一組 `sk-...` 金鑰（確認具備 `Asr` 與 `Furen-std` 等模型權限）。
2. **下載並啟動 App**：自 [GitHub Releases](https://github.com/WangBens/NKUST_iAI_Note-tools/releases/latest) 下載對應平台安裝包；首次啟動桌面版會詢問是否建立桌面或安裝資料夾捷徑。
3. **依 6 步驟完成筆記**：驗證 API Key → 上傳錄音檔 → 選擇「學習重點講義」或「僅校正逐字稿」與模型（推薦 `Furen-std`）→ 選填補充要求 → 等待即時進度（LLM 階段約 1–4 分鐘）→ 透過頂部目錄預覽並下載 `.md`。

### 開發者本地啟動

必備環境：**Git**、**Node.js `>= 22.13.0`**、**pnpm**（`corepack enable`）；若要開發或編譯 Tauri 桌面版另需 **Rust (`rustup`)**。

```bash
# 1. 取得原始碼並安裝相依套件
git clone https://github.com/WangBens/NKUST_iAI_Note-tools.git
cd NKUST_iAI_Note-tools
corepack enable
pnpm install

# 2. 啟動網頁開發模式（需開啟兩個終端機）
pnpm run bridge   # 終端機 1：Node 本機音訊與 LLM 橋接器 (:4175)
pnpm run dev      # 終端機 2：前端 Web 介面 (:3000)

# 3. 或啟動 Tauri v2 桌面開發模式（先準備本機 FFmpeg Sidecar）
node scripts/prepare-ffmpeg-sidecar.mjs
pnpm run tauri:dev

# 4. 執行自動化測試（離線模擬，零 Token 消耗）
pnpm run test
cargo test --manifest-path src-tauri/Cargo.toml
```

---

## 🔧 進階部署與設定

<details>
<summary>⚙️ Ubuntu Server / Systemd 服務部署指南（三層服務架構）</summary>

本專案完整保留伺服器端三層服務架構（`Gateway :3000` → `Web :3001` + `Bridge :4175`），適合部署於 Ubuntu 搭配 Cloudflare Tunnel 或 Tailscale 對外提供網頁版服務：

1. **建置前端並測試**：
   ```bash
   corepack enable
   pnpm install --frozen-lockfile
   pnpm run build
   ```
2. **安裝與啟用 3 個 Systemd 服務**（依實際路徑調整 `WorkingDirectory` 與 `IAI_ALLOWED_ORIGINS`）：
   - `study-notes-web.service`：以 `node_modules/.bin/vinext start --hostname 127.0.0.1 --port 3001` 提供前端頁面。
   - `study-notes-bridge.service`：執行 `node --experimental-strip-types local/iai-bridge.mjs` 負責音訊切段與 LLM 代理。
   - `study-notes-gateway.service`：執行 `node local/ubuntu-gateway.mjs` 作為統一反向代理入口（含同源檢查與 CSP 安全標頭）。
   ```bash
   systemctl --user daemon-reload
   systemctl --user enable --now study-notes-web.service study-notes-bridge.service study-notes-gateway.service
   systemctl --user status study-notes-web.service study-notes-bridge.service study-notes-gateway.service
   ```

</details>

<details>
<summary>🔧 完整環境變數與離線模擬測試模式</summary>

| 變數名稱 | 預設值 | 說明 |
| --- | --- | --- |
| `STUDY_PORT` | `3000` | Gateway 對外監聽埠號 |
| `STUDY_WEB_PORT` | `3001` | Vinext Web Server 本機埠號 |
| `STUDY_HOSTS` | `127.0.0.1` | Gateway 綁定主機位址（逗號分隔） |
| `IAI_BRIDGE_PORT` | `4175` | Node Bridge 監聽埠號 |
| `IAI_ALLOWED_ORIGINS` | `http://127.0.0.1:3000,http://localhost:3000` | 允許呼叫 Bridge 的額外正式網域（逗號分隔） |
| `IAI_ASR_URL` / `IAI_CHAT_URL` | 高科 iAI 正式端點 | 覆寫上游語音轉錄或對話 API 網址（測試用） |
| `IAI_CHAT_HEARTBEAT_MS` | `10000` | LLM 長連線心跳間隔（毫秒） |
| `FFMPEG_BIN` | 自動偵測 | 指定自訂 `ffmpeg` 執行檔路徑 |
| `FORCE_SHORTCUT_PROMPT` | `0` | 設為 `1` 可於開發模式測試首次啟動捷徑彈窗 |

**離線模擬測試（不消耗任何 iAI 額度）**：
```bash
pnpm run mock   # 終端機 1：啟動模擬 iAI 伺服器 (127.0.0.1:4174)
pnpm run dev    # 終端機 2：啟動開發伺服器
```
開啟 `http://localhost:3000/?testMode=1` 並輸入 `test-valid-key` 即可離線體驗完整 6 步驟流程。

</details>

<details>
<summary>📱 Android APK 與 Tauri v2 桌面版手動打包說明</summary>

- **自行編譯 Audio-only FFmpeg Sidecar（~3–4 MB）**：
  ```bash
  # Linux / macOS / Windows (MSYS2 MINGW64)
  bash scripts/build-ffmpeg-audio-only.sh x86_64-unknown-linux-gnu src-tauri/binaries
  ```
- **打包 Tauri v2 桌面安裝包**：
  ```bash
  pnpm run tauri:build
  ```
  產出物位於 `src-tauri/target/release/bundle/`。若需啟用自動更新簽章，請設定 `TAURI_SIGNING_PRIVATE_KEY`（及選用 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`）環境變數，並將對應公鑰填入 `src-tauri/tauri.conf.json` 的 `plugins.updater.pubkey`。
- **自行編譯 Android APK**（需 JDK 17 與 Android SDK）：
  ```bash
  cd android
  gradle -PAPP_VERSION=2.0.1 assembleRelease
  ```
  GitHub Actions 發布時須於 Repository Secrets 設定 `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASS`、`ANDROID_KEY_ALIAS` 與 `ANDROID_KEY_PASS`。

</details>

---

## 🧪 品質驗證與工程文件

本專案在每次 CI 發布前皆強制執行 **130 項 JS/TS 自動化測試**（涵蓋 100 MB 邊界、ASR 退化清洗、來源錨定防腦補、KaTeX 公式修復、斷點續跑、並發去重、模型篩選與 `s2twp` 台灣術語轉換）以及 **18 項 Rust `cargo test` 單元測試**（涵蓋 Tauri CORS、內嵌橋接器去重、模型過濾、OpenCC `s2twp`、金鑰去敏與 FFmpeg 參數驗證）。

- 📊 **完整測試驗收報告**：[TEST_REPORT.md](./TEST_REPORT.md)
- 🤖 **高科 iAI 模型核對與上下限**：[MODEL_VERIFICATION.md](./MODEL_VERIFICATION.md)（支援 `Asr`、`Furen-std`、`Furen-large`、`Furen-omni`、`Furen-coder`、`Furen-agent`、`Furen-max`、`Nkust`）

---

## 🗺️ 開發路線圖與授權

- [x] 百 MB 大檔自動分段轉碼、ASR 跳針清洗與邊界去重
- [x] 單次直出五段式學習講義引擎、來源錨定防腦補與 KaTeX 公式驗證
- [x] 跨平台原生桌面版遷移至 **Tauri v2 + Rust** 與 Audio-only FFmpeg 極致瘦身
- [x] Android 正式固定簽章 APK 與 GitHub Actions 全平台自動化發布
- [x] 結果頁可折疊目錄錨點與處理進度預估時間提示
- [ ] 補齊實機操作深淺色介面截圖與操作示範 GIF
- [ ] 探索更多匯出格式（如 PDF 講義與 Anki 記憶卡）

完整版本演進請參閱 [CHANGELOG.md](./CHANGELOG.md)。本專案採用 [MIT License](./LICENSE) 開源授權，歡迎自由使用、修改與貢獻。
