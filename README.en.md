<div align="center">

<img src="public/icon.png" width="110" alt="NKUST iAI Note Tools Logo" />

# NKUST iAI Note Tools｜知音筆記

**Turn instructor-permitted classroom recordings into clean, structured study handouts powered by NKUST's campus AI models.**

[繁體中文](./README.md) • [English](./README.en.md) • [Download Latest](https://github.com/WangBens/NKUST_iAI_Note-tools/releases/latest) • [Changelog](./CHANGELOG.md) • [Test Report](./TEST_REPORT.md)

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

## 🖼️ Preview

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/preview-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/images/preview-light.png" />
    <img alt="NKUST iAI Note Tools Preview" src="docs/images/preview-light.png" width="880" />
  </picture>
  <br />
  <sub>Guided 6-step workflow with live segmentation progress & ETA, KaTeX math preview, and a collapsible Table of Contents.</sub>
</div>

> **Academic Ethics & Privacy**: Always record lectures only with explicit instructor permission and use generated notes strictly for personal study. All audio transcoding runs locally on your machine; your API Key stays in volatile runtime memory and is never persisted to databases, cookies, or recovery files.

---

## ✨ Key Features

- **Ultra-Lightweight Native Desktop App (Tauri v2 + Rust)**: Starting in `v2.0.0`, Chromium and the embedded Node.js runtime are replaced by the OS native WebView, a pure Rust backend, and a stripped audio-only FFmpeg sidecar—zero Node.js or FFmpeg install required, dramatically shrinking installers (Windows setup **~5.09 MB**, macOS `.dmg` **~7.22 MB**, Linux `.deb` **~6.01 MB**, Linux `.AppImage` **~85.8 MB** incl. WebKitGTK, Android APK **~174 KB**).
- **100 MB Auto-Segmentation & ASR Cleanup**: Accepts `MP3`, `M4A`, and `WAV` up to **100 MB**, transcoding locally into mono 16 kHz / 32 kbps MP3 segments (3 min each) for NKUST iAI `Asr`, while stripping speech-recognition loops and boundary overlaps.
- **Single-Shot Grounded Handout Engine**: Summarizes up to 60,000 characters in a single call with thinking mode disabled (`enable_thinking: false`), programmatic source-number grounding, short-audio conciseness guards, preserved English terminology, and validated KaTeX math.
- **Checkpoint Recovery & Zero Wasted Quota**: Credential-isolated request deduplication, keep-alive heartbeats, and key-free **"Download Recovery File"** checkpoints let interrupted sessions resume without re-billing completed work.
- **Signed Auto-Updates & Interactive Note Navigation**: Desktop builds support one-click Tauri v2 minisign updates and a first-launch shortcut prompt; the result view provides a collapsible **Table of Contents** and instant `.md` export for Notion, Obsidian, or HackMD.

---

## 📦 Quick Download

> **Upgrading from `v1.x` (Electron) to `v2.0.0` (Tauri v2)**: Because `v2.0.0` switches the updater from Electron SHA-256 verification to Tauri minisign (`latest.json`), `v1.x` users need to download and install `v2.0.0` manually once; all future `v2.x` releases will auto-update seamlessly.

| Platform | Arch / Type | Format | Measured Size & Notes | Download |
| --- | --- | --- | --- | --- |
| **Windows** | 64-bit (`x64`) | `*-setup.exe` | **~5.09 MB** · Standard NSIS installer, ready out of the box (click "Run anyway" if SmartScreen prompts) | [Download](https://github.com/WangBens/NKUST_iAI_Note-tools/releases/latest) |
| **macOS** | Apple Silicon (`arm64`) | `*.dmg` | **~7.22 MB** · Drag into Applications (right-click → Open on first launch if Gatekeeper prompts) | [Download](https://github.com/WangBens/NKUST_iAI_Note-tools/releases/latest) |
| **Linux** | 64-bit (`x64`) | `*.deb` / `*.AppImage` | `.deb` **~6.01 MB** (`apt install`); `.AppImage` **~85.8 MB** (includes WebKitGTK, `chmod +x` to run) | [Download](https://github.com/WangBens/NKUST_iAI_Note-tools/releases/latest) |
| **Android** | ARM64 / Universal | `*-android.apk` | **~174 KB** · Signed with a persistent release key for seamless in-place upgrades | [Download](https://github.com/WangBens/NKUST_iAI_Note-tools/releases/latest) |
| **Self-Hosted Web** | Ubuntu / LAN / Mobile Web | Source Deploy | Keeps the full `vinext` + `local/` 3-tier server stack; supports mobile "Add to Home Screen" | [Deploy Guide](#-advanced-deployment--configuration) |

---

## 🏗️ Architecture & Data Flow

```mermaid
flowchart LR
    Audio["Lecture Audio<br/>MP3 · M4A · WAV ≤ 100 MB"] --> UI["Frontend UI<br/>React 19 + KaTeX + Note TOC"]
    UI -->|"Desktop: Tauri v2 Rust Bridge<br/>Web: Gateway → Node Bridge"| Bridge["Local Bridge<br/>CORS · Heartbeat · Dedup"]
    Bridge -->|"Mono 16kHz / 32kbps<br/>180s Segments"| FFmpeg["Audio-Only FFmpeg<br/>Sidecar (~3–4 MB)"]
    FFmpeg -->|"MP3 Segments"| Asr["NKUST iAI Asr<br/>whisper Transcription"]
    Asr -->|"Loop Cleanup + Overlap Merge"| LLM["NKUST iAI LLM<br/>Nkust / Furen Series"]
    LLM -->|"Source Grounding + KaTeX Check"| Output["Structured Study Handout<br/>Markdown (.md) Export"]
```

---

## 🚀 Quick Start

### General Users (No Developer Tools Needed)

1. **Get your NKUST iAI API Key**: Sign in to the [NKUST iAI Platform](https://www.iai.nkust.edu.tw/) with your campus account and create an `sk-...` key with access to `Asr` and an LLM (`Furen-std` recommended).
2. **Download & Launch**: Grab the installer for your OS from [GitHub Releases](https://github.com/WangBens/NKUST_iAI_Note-tools/releases/latest). On first launch, choose whether to place a shortcut on your Desktop or in the installation folder.
3. **Follow the 6-Step Wizard**: Verify API Key → Upload audio → Pick **Structured Study Handout** or **Transcript Only** + model → Add optional instructions → Watch live progress & ETA (1–4 min for LLM) → Browse via the top TOC and export `.md`.

### Developers (Run Locally from Source)

Prerequisites: **Git**, **Node.js `>= 22.13.0`**, **pnpm** (`corepack enable`); **Rust (`rustup`)** is also required for Tauri desktop builds.

```bash
# 1. Clone and install dependencies
git clone https://github.com/WangBens/NKUST_iAI_Note-tools.git
cd NKUST_iAI_Note-tools
corepack enable
pnpm install

# 2. Run in Web Dev Mode (requires two terminals)
pnpm run bridge   # Terminal 1: Node local audio & LLM bridge (:4175)
pnpm run dev      # Terminal 2: Frontend Web UI (:3000)

# 3. Or run the Tauri v2 Desktop App in Dev Mode
node scripts/prepare-ffmpeg-sidecar.mjs
pnpm run tauri:dev

# 4. Run Automated Tests (offline mock, zero API quota consumed)
pnpm run test
cargo test --manifest-path src-tauri/Cargo.toml
```

---

## 🔧 Advanced Deployment & Configuration

<details>
<summary>⚙️ Ubuntu Server / Systemd Deployment Guide (3-Tier Web Stack)</summary>

The server-side 3-tier architecture (`Gateway :3000` → `Web :3001` + `Bridge :4175`) remains fully intact for hosting the web app on Ubuntu behind Cloudflare Tunnel or Tailscale:

1. **Build the web application**:
   ```bash
   corepack enable
   pnpm install --frozen-lockfile
   pnpm run build
   ```
2. **Configure and start the 3 systemd unit files** (update `WorkingDirectory` and `IAI_ALLOWED_ORIGINS` to match your server):
   - `study-notes-web.service`: serves the frontend via `node_modules/.bin/vinext start --hostname 127.0.0.1 --port 3001`.
   - `study-notes-bridge.service`: runs `node --experimental-strip-types local/iai-bridge.mjs` for FFmpeg segmentation and LLM proxying.
   - `study-notes-gateway.service`: runs `node local/ubuntu-gateway.mjs` as the unified reverse proxy with same-origin checks and CSP headers.
   ```bash
   systemctl --user daemon-reload
   systemctl --user enable --now study-notes-web.service study-notes-bridge.service study-notes-gateway.service
   systemctl --user status study-notes-web.service study-notes-bridge.service study-notes-gateway.service
   ```

</details>

<details>
<summary>🔧 Environment Variables & Offline Mock Mode</summary>

| Variable | Default | Description |
| --- | --- | --- |
| `STUDY_PORT` | `3000` | Public Gateway listening port |
| `STUDY_WEB_PORT` | `3001` | Local Vinext Web Server port |
| `STUDY_HOSTS` | `127.0.0.1` | Comma-separated Gateway bind hosts |
| `IAI_BRIDGE_PORT` | `4175` | Local Node Bridge listening port |
| `IAI_ALLOWED_ORIGINS` | `http://127.0.0.1:3000,http://localhost:3000` | Additional allowed origins (comma-separated) |
| `IAI_ASR_URL` / `IAI_CHAT_URL` | NKUST iAI production URLs | Override upstream endpoints (useful for testing) |
| `IAI_CHAT_HEARTBEAT_MS` | `10000` | LLM keep-alive heartbeat interval in milliseconds |
| `FFMPEG_BIN` | Auto-detected | Override path to the `ffmpeg` binary |
| `FORCE_SHORTCUT_PROMPT` | `0` | Set to `1` to test the first-launch shortcut dialog in dev mode |

**Offline Mock Mode (Zero iAI Quota Consumed)**:
```bash
pnpm run mock   # Terminal 1: Start local mock iAI server (127.0.0.1:4174)
pnpm run dev    # Terminal 2: Start dev server
```
Open `http://localhost:3000/?testMode=1` and enter `test-valid-key` to try the entire 6-step workflow offline.

</details>

<details>
<summary>📱 Manual Android APK & Tauri v2 Desktop Packaging</summary>

- **Compile Audio-Only FFmpeg Sidecar (~3–4 MB)**:
  ```bash
  # Linux / macOS / Windows (MSYS2 MINGW64)
  bash scripts/build-ffmpeg-audio-only.sh x86_64-unknown-linux-gnu src-tauri/binaries
  ```
- **Build Tauri v2 Desktop Installers**:
  ```bash
  pnpm run tauri:build
  ```
  Installers are output to `src-tauri/target/release/bundle/`. To sign updater artifacts, set `TAURI_SIGNING_PRIVATE_KEY` (and optional `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`) and place the matching public key in `src-tauri/tauri.conf.json` (`plugins.updater.pubkey`).
- **Build Android APK locally** (requires JDK 17 & Android SDK):
  ```bash
  cd android
  gradle -PAPP_VERSION=2.0.1 assembleRelease
  ```
  Release CI requires `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASS`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASS` in GitHub Repository Secrets.

</details>

---

## 🧪 Testing & Verification

Every release is gated by **130 JS/TS automated tests** (100 MB limits, ASR loop cleanup, source-grounding anti-hallucination, KaTeX repair, checkpoint recovery, request deduplication, model filtering, and `s2twp` Taiwan terminology conversion) plus **18 Rust `cargo test` unit tests** (Tauri CORS, embedded bridge deduplication, model filtering, OpenCC `s2twp`, secret redaction, and FFmpeg argument verification).

- 📊 **Full Test & Acceptance Report**: [TEST_REPORT.md](./TEST_REPORT.md)
- 🤖 **Official NKUST iAI Model & Context Verification**: [MODEL_VERIFICATION.md](./MODEL_VERIFICATION.md) (`Asr`, `Furen-std`, `Furen-large`, `Furen-omni`, `Furen-coder`, `Furen-agent`, `Furen-max`, `Nkust`)

---

## 🗺️ Roadmap & License

- [x] 100 MB auto-segmentation, ASR loop cleanup, and boundary overlap merging
- [x] Single-shot 5-part study handout engine with programmatic anti-hallucination & KaTeX verification
- [x] Desktop migration from Electron to **Tauri v2 + Rust** with stripped Audio-only FFmpeg sidecar
- [x] Persistent-key signed Android APK and multi-platform GitHub Actions release pipeline
- [x] Collapsible note Table of Contents and LLM progress ETA hints
- [ ] Capture light/dark UI preview screenshots and walkthrough GIF
- [ ] Explore additional export targets (PDF handouts, Anki flashcards)

See [CHANGELOG.md](./CHANGELOG.md) for the full release history. Released under the [MIT License](./LICENSE).
