# NKUST iAI Note Tools｜Classroom Audio to Study Notes Tool

**Language / 語言**：[繁體中文](./README.md) | [English](./README.en.md)

---

## 🌱 Project Purpose

> **"When an instructor permits recording in class, students can use their lecture recordings with the university's AI models to organize a personalized, well-structured set of study notes."**

University lectures often deliver a large amount of information in a short time, making it difficult for students to both listen attentively and take verbatim notes. The **National Kaohsiung University of Science and Technology (NKUST) iAI Platform** provides speech recognition (`Asr`) and Large Language Models (`Nkust` and `Furen` series) for faculty and students. This open-source tool is built to help students make the most of those campus resources:

- **Respect Classroom Policies**: Always obtain explicit permission from your instructor before recording any lecture, and use the generated notes strictly for personal study and review.
- **Leverage Campus AI Resources**: Connects directly using your own NKUST iAI API Key—no external paid transcription service required.
- **Privacy First, Zero Data Retention**: All audio segmentation and file processing run locally on your own device. Your API Key is kept only in volatile runtime memory and is never written to databases, cookies, or recovery files.
- **Fully Open Source (MIT License)**: Free for students, educators, and developers to download, deploy, learn from, and extend.

---

## ✨ Full Feature Overview

1. **Automatic Large-Audio Segmentation & Transcoding (Bypass Upload & Timeout Limits)**
   - Supports `MP3`, `M4A`, and `WAV` files up to **100 MB** per file.
   - Uses built-in `ffmpeg-static` to automatically transcode long recordings into mono 16 kHz / 32 kbps MP3 segments (3 minutes each) and send them sequentially to NKUST iAI `Asr` (backed by `whisper`), preventing upstream `413 Request Entity Too Large` errors and reverse-proxy timeouts.
2. **ASR Repetition Loop & Boundary Overlap Cleanup**
   - Automatically detects and removes repetitive speech-recognition hallucination loops and duplicate sentences across segment boundaries.
3. **Traditional Chinese Transcript Correction (Preserving English Terminology)**
   - Corrects homophone typos, punctuation, and sentence boundaries using NKUST iAI LLMs and `opencc-js`, while preserving English technical terms, mathematical formulas, and code indentation.
4. **Single-Shot Whole-Transcript Direct Markdown & Programmatic Anti-Hallucination Engine (New in `v1.1.0`)**
   - **Single-Shot Direct Markdown (`lib/direct-study.ts`)**: Leverages NKUST iAI's `128K–1M` context windows to read the entire transcript (up to 60,000 characters) in **1 single call** and output one cohesive 5-part Traditional Chinese Markdown handout directly—eliminating fragmented stitching and JSON-escaping glitches. Extraordinarily long recordings (> 60,000 characters) automatically split into large parts with 1 final consolidation pass.
   - **Dual-Layer Thinking Mode Disabled (`enable_thinking: false`)**: Enforces `chat_template_kwargs: { enable_thinking: false }` (verified `reasoning_tokens = 0`) and `temperature: 0.1` across both frontend and local bridge for faster responses and minimal hallucination.
   - **Universal Programmatic Source-Grounding (`enforceSourceGrounding`)**: Extracts all Arabic/Chinese spoken numbers and hex literals from the transcript to automatically strip unsourced hardware specs, external architectures, hypothetical entities, ASR-typo commentary, and token degeneration, paired with strict KaTeX math validation.
   - **Structured 5-Part Study Handout**: Outputs a unified "What This Lecture Covers (with Reading Order & Core Takeaways)", "Bilingual Glossary / Symbols & Units", clearly segmented teaching chapters with bullet lists, "Summary Table", "Common Pitfalls & Misconceptions", "Predicted Exam Questions", and "Pre-Exam Self-Check".
5. **Checkpoint Resume & Zero Wasted API Quota**
   - Supports browser local caching and **"Download Recovery File (No API Key)"**, allowing interrupted jobs to resume or export completed notes without re-billing tokens, while maintaining full zero-token backward compatibility with legacy recovery files.
6. **Cross-Platform Native Desktop App (Windows / macOS / Linux)**
   - Packaged as an Electron desktop application that automatically launches the embedded `Bridge`, `Web Server`, and `Gateway` in the background—no terminal commands, Node.js, or FFmpeg installation required.
   - **First-Launch Shortcut Prompt**: Upon first launch after installation, a dialog asks **"Create a shortcut on your Desktop?"**—selecting **"Yes"** creates the shortcut on your Desktop; selecting **"No"** creates it inside your installation folder (supporting Windows `.lnk`, macOS `.app` symlink, and Linux `.desktop` launcher).
   - **Auto-Check & Top-Left One-Click Auto-Update (New in `v1.2.0`)**: Automatically checks GitHub Releases on desktop app launch; when a newer release is available, an **"Update to vX.X.X"** button appears next to the top-left logo, streaming download progress and launching the platform installer automatically (web version remains unchanged).

---

## 🤖 Supported NKUST iAI Models & Pricing

For the complete official verification table, see [MODEL_VERIFICATION.md](./MODEL_VERIFICATION.md) (pricing unit: per 1M tokens):

| Model Alias | Underlying Model | Category | Prompt Pricing | Completion Pricing | Recommended Use |
| --- | --- | --- | ---: | ---: | --- |
| `Asr` | `whisper` | Speech Processing (ASR & TTS) | 1/1M | 1/1M | Segmented lecture audio transcription |
| `Nkust` | `Nkust` | Large Language Model (LLM) | 0.09/1M | 0.34/1M | NKUST campus-native language model |
| `Furen-omni` | `nemotron-omni-30b` | Large Language Model (LLM) | 0.1/1M | 0.2/1M | Multimodal & general note organization |
| `Furen-std` | `nemotron-3-super-120b` | Large Language Model (LLM) | 0.15/1M | 0.3/1M | Balanced & reliable study notes (Default) |
| `Furen-coder` | `nemotron-3-super-120b` | Large Language Model (LLM) | 0.2/1M | 0.4/1M | Programming & technical courses |
| `Furen-large` | `nemotron-3-super-120b` | Large Language Model (LLM) | 0.2/1M | 0.4/1M | Long lectures & complex context |
| `Furen-max` | `nvidia-nemotron-3-ultra-550b-a55b` | Large Language Model (LLM) | 0.5/1M | 1/1M | Highest-tier organization & reasoning |

---

## 🏗️ System Architecture & How It Works

```mermaid
flowchart LR
    UI["Desktop App Window / Browser UI<br/>React 19 + KaTeX Preview"] -->|HTTP :3000| Gateway["Gateway<br/>local/ubuntu-gateway.mjs"]
    Gateway -->|Frontend Pages| Web["Web Server :3001<br/>Vinext App Router"]
    Gateway -->|/api/audio/*| Bridge["Local Bridge :4175<br/>local/iai-bridge.mjs + ffmpeg"]
    Bridge -->|POST /audio/transcriptions<br/>POST /chat/completions| iAI["NKUST iAI API<br/>Asr + Nkust / Furen LLM"]
```

| Core Module | Responsibility |
| --- | --- |
| `electron/main.mjs` | Electron main process: orchestrates all three local services, dynamic port allocation, cross-platform `ffmpeg` path resolution, and the first-launch shortcut prompt |
| `local/iai-bridge.mjs` | Local FFmpeg audio segmentation, iAI API proxy, NDJSON progress streaming, heartbeat keep-alive, and concurrent request deduplication |
| `local/ubuntu-gateway.mjs` | Unified reverse proxy, same-origin enforcement, CSP security headers, and payload size guards |
| `lib/iai-workflow.ts` | File validation, ASR loop cleanup, transcript splitting, `enforceSourceGrounding` programmatic anti-hallucination engine, KaTeX validation, and Markdown export |
| `lib/direct-study.ts` | Single-shot whole-transcript direct Markdown engine (1 call up to 60,000 chars, thinking disabled, large-part fallback for ultra-long recordings) |
| `lib/generic-content.ts` | Semantic unit splitting, filter/receipt parsing, local malformed JSON syntax pre-repair, and numeric arithmetic verification |
| `lib/generic-study.ts` | Recovery cache compatibility layer, resume verification, and multi-stage pipeline core |
| `lib/generic-reader.ts` | Local 5-part handout assembler, H3 chapter unpacking, table/list normalization, and grounded review section completion |

---

## 📜 Changelog & Version Control

This project uses **Semantic Versioning (`vMAJOR.MINOR.PATCH`)**. Pushing a release Git Tag (`v*`) automatically triggers GitHub Actions (`.github/workflows/release-desktop.yml`) to run all **121 automated tests** and build native packages for **Windows, macOS (Apple Silicon `arm64`), Linux, and Android** along with `SHA256SUMS.txt`, publishing them directly to [GitHub Releases](https://github.com/WangBens/NKUST_iAI_Note-tools/releases).

| Version | Release Date | Highlights & Version Controls |
| --- | --- | --- |
| **`v1.3.3`** | 2026-12-24 | • **CI Security Hardening**: Passed `RELEASE_TAG` via `env:` instead of direct shell interpolation, anchored `CHANGELOG.md` section extraction (preventing `v1.3.2` from matching `v1.3.20`), and made missing Android signing Secrets fail the release build instead of shipping a debug APK.<br>• **Smaller Desktop Bundles**: Removed unused macOS `x64` targets from `package.json` and moved the `shadcn` CLI from `dependencies` to `devDependencies` to shrink `app.asar`.<br>• **Accurate TOC Anchors & Collapsible Layout**: Switched TOC extraction to Remark AST + normalized heading text matching (preventing anchor drift on formatted headings) and added a max-height scrollable / collapsible toggle for long notes.<br>• **Stronger Short-Audio Guard & Detailed Install Docs**: Tightened short-transcript anti-over-expansion rules and expanded bilingual README installation, prerequisites, and 6-step usage guides. |
| **`v1.3.2`** | 2026-12-23 | • **Persistent Android Release Signing via GitHub Secrets**: Removed hardcoded keystore passwords from `build.gradle` and the CI workflow; release APKs are now signed using GitHub Secrets (`ANDROID_KEYSTORE_BASE64`, etc.) so Android users can upgrade in place without uninstalling.<br>• **Short-Audio Conciseness Rule & Output Positioning**: Added an anti-over-expansion rule for short recordings in `lib/direct-study.ts` and clarified the Step 3 card copy to explain the "Structured Study Handout" output style.<br>• **Estimated Progress Duration & Result Table of Contents**: Step 5 now displays an estimated duration hint (`模型整理中（約需 1–4 分鐘）`) during LLM summarization so users know it is not frozen; Step 6 adds a clickable **Table of Contents** anchor bar at the top of long notes.<br>• **Bilingual Documentation Alignment**: Corrected macOS download docs to Apple Silicon (`arm64`) only, added `v1.3.1` to the changelog, and unified all test count references to **121 tests**. |
| **`v1.3.1`** | 2026-12-22 | • **Auto-Updater SHA-256 Integrity Verification**: Desktop updater now verifies the downloaded installer against the GitHub Releases asset SHA-256 digest (and publishes `SHA256SUMS.txt`), deleting the file and aborting execution on mismatch.<br>• **Android WebView Hardening & Domain Allowlist**: Disabled `setAllowFileAccess` and `setAllowContentAccess`, and restricted the JS download bridge to `studynotes.wangbens.com` only.<br>• **UX & Codebase Maintenance**: Unified the 100 MB file-size limit constant, removed 8 unused template dependencies (shrinking installers by 5–9 MB), extracted UI components, and pinned GitHub Actions to commit SHAs (**121 automated tests passing**). |
| **`v1.3.0`** | 2026-11-24 | • **Android Mobile APK Support**: GitHub Releases builds Windows (`exe`/`zip`), macOS (`arm64.dmg`/`arm64-mac.zip`), Linux (`AppImage`/`deb`), and `android.apk` with native file picker and direct Markdown export to Android Downloads.<br>• **"Check for Updates" Button & Confirmation Modal**: Added an always-available top-left "Check for Updates" button (plus automatic background checks) that opens a release-notes modal and starts updating only after user confirmation.<br>• **UI Polish & LaTeX Recovery Fix**: Added the open-source GitHub link to the main screen, hid the right-side scrollbar, isolated `<system_rules>` from `<lecture_transcript>`, and ensured malformed LaTeX never pauses export. |
| **`v1.2.0`** | 2026-11-24 | • **Desktop Auto-Check & Top-Left One-Click Auto-Update**: Added `electron/preload.cjs` and `electron/updater-utils.mjs` so the desktop app automatically checks GitHub Releases on launch; when a newer version is available, a top-left update button appears, streams download progress, and launches the OS-specific installer automatically (web UI stays unchanged).<br>• **Auto-Updater Unit Tests**: Expanded automated test coverage to **119 tests**. |
| **`v1.1.0`** | 2026-11-23 | • **Single-Shot Whole-Transcript Direct Markdown (`lib/direct-study.ts`)**: Processes up to 60,000 characters in 1 single call to generate one cohesive 5-part Markdown handout directly—eliminating fragmented stitching and JSON-escaping corruption while cutting latency and token usage dramatically.<br>• **Dual-Layer Thinking Mode Disabled**: Enforces `enable_thinking: false` (verified `reasoning_tokens = 0`) and `temperature: 0.1` across frontend and bridge.<br>• **Universal Programmatic Anti-Hallucination Engine (`enforceSourceGrounding`)**: Cross-checks spoken Arabic/Chinese numbers and hex literals against the transcript to block unsourced specs, external architectures, hypothetical entities, and token degeneration.<br>• **Live 6-Domain & 6-Model Benchmark**: Confirmed `Furen-std` as the top all-around model, raised single-file limit to **100 MB**, and expanded automated test coverage to **117 tests**. |
| **`v1.0.2`** | 2026-11-21 | • **Updated Official Models & Pricing**: Added `Nkust` and `Furen-coder`, and synced underlying model mappings for `Asr` (`whisper`), `Furen-std` (`nemotron-3-super-120b`), and `Furen-max` (`nvidia-nemotron-3-ultra-550b-a55b`).<br>• **Official 3-Platform Desktop App Releases**: Fixed Linux `.deb` maintainer metadata and published Windows, macOS, and Linux installers simultaneously to GitHub Releases.<br>• **Dedicated Bilingual Docs**: Provided synchronized Traditional Chinese (`README.md`) and English (`README.en.md`) documentation. |
| **`v1.0.1`** | 2026-11-21 | • **First-Launch Shortcut Prompt**: Prompts users on first launch to create a shortcut on the Desktop (`Yes`) or in the installation folder (`No`), supporting Windows `.lnk`, macOS `.app`, and Linux `.desktop`.<br>• **Enhanced Local JSON Repair**: Automatically repairs missing colons (e.g., `"body"> ...`), misquoted fields, Chinese closing quotes, and trailing phantom commentary objects locally at zero token cost, and expands bisection retry budgets. |
| **`v1.0.0`** | 2026-11-21 | • **Desktop App Packaging**: Integrated Electron with ASAR packaging and unpacked `ffmpeg-static` for one-click GUI launch without terminal commands or Node.js.<br>• **Open-Source Release**: Removed all environment-specific paths/secrets and added the MIT License and full documentation. |
| **`v0.9.x`** | 2026-11-19 | • **Multi-Stage Verified Pipeline & 2-Way Concurrency**: Introduced Filter → Write → Independent Review → Local Merge, key-free recovery checkpoints, strict KaTeX validation, and arithmetic verification. |
| **`v0.5.x`** | 2026-09-25 | • **Three-Tier Architecture & Timeout Keep-Alive**: Built `Gateway + Web + Bridge` with NDJSON streaming, heartbeat keep-alive (preventing Cloudflare 524), and concurrent request deduplication. |

---

## 💻 Detailed Installation & Usage Guide

### Prerequisites: Obtain Your NKUST iAI API Key (Required for All Modes)

1. Sign in to the **NKUST iAI Platform** (`https://www.iai.nkust.edu.tw/`) with your campus account.
2. Open your API Key management page, create a new key, and copy the `sk-...` **API Key**.
3. Ensure your account has remaining quota and access to `Asr` (speech recognition) plus at least one LLM (default recommendation: `Furen-std`).
4. **Privacy Note**: Your API Key is stored only in volatile runtime memory and is never written to databases, cookies, or recovery files; closing the window clears it immediately.

---

### Option 1: Download Cross-Platform Desktop / Android App (Recommended — No Node.js or FFmpeg Required)

Visit [**GitHub Releases**](https://github.com/WangBens/NKUST_iAI_Note-tools/releases) and download the package for your platform (each release includes `SHA256SUMS.txt` for integrity verification):

- **Windows (64-bit)**
  - Download `NKUST.iAI.Note.Tools.Setup.x.x.x.exe` (Standard Installer) or `NKUST.iAI.Note.Tools-x.x.x-win.zip` (Portable — extract and launch `NKUST iAI Note Tools.exe`).
  - If Windows Defender SmartScreen prompts on first launch, click **"More info → Run anyway"**.
- **macOS (Apple Silicon `arm64`)**
  - Download `NKUST.iAI.Note.Tools-x.x.x-arm64.dmg` (drag the app into Applications) or `NKUST.iAI.Note.Tools-x.x.x-arm64-mac.zip`.
  - If Gatekeeper warns about an unidentified developer on first launch, right-click the app and choose **"Open"**, or allow it in **System Settings → Privacy & Security**.
  - *(Intel Mac users can use the web version directly or run from source via Option 3.)*
- **Linux (Ubuntu / Debian / Universal 64-bit)**
  - **AppImage (Portable)**:
    ```bash
    chmod +x NKUST.iAI.Note.Tools-x.x.x.AppImage
    ./NKUST.iAI.Note.Tools-x.x.x.AppImage
    ```
  - **Debian / Ubuntu `.deb` Package**:
    ```bash
    sudo apt install ./nkust-iai-note-tools_x.x.x_amd64.deb
    ```
- **Android Mobile**
  - Download `NKUST-iAI-Note-Tools-x.x.x-android.apk`, open it on your device, and allow **"Install unknown apps"**. Starting from `v1.3.2`, release APKs use a persistent signing key so future versions can upgrade in place without uninstalling.

> **💡 First-Launch Tip**: On first desktop launch, a dialog asks **"Create a shortcut on your Desktop?"**—select **"Yes"** to place it on your Desktop, or **"No"** to place it in your installation folder. Whenever a new GitHub Release is published, the top-left **"Check for Updates"** button verifies the SHA-256 digest and updates with one click.

---

### Option 2: 6-Step Usage Walkthrough (Desktop, Web & Mobile)

1. **Step 1｜Verify API Key**: Paste your NKUST iAI API Key and click **Verify** to confirm connectivity and load available models.
2. **Step 2｜Upload Lecture Audio**: Drag & drop or pick an `MP3`, `M4A`, or `WAV` file (up to **100 MB**). You can also load a previously saved recovery file on the home screen at zero token cost.
3. **Step 3｜Choose Output Mode & AI Model**:
   - **Structured Study Handout**: Organizes the lecture into clear chapters, bullet points, glossary, formulas, and pre-exam self-check (recommended model: `Furen-std`).
   - **Transcript Correction Only**: Fixes Traditional Chinese homophone typos and punctuation while staying verbatim to the speaker.
4. **Step 4｜Additional Instructions (Optional)**: Provide course context, specific terminology spellings, or focus areas.
5. **Step 5｜Live Progress & Checkpoint Recovery**: Tracks **Upload → Asr Transcription → LLM Organization → Complete** with estimated wait times (LLM summarization typically takes 1–4 minutes). If interrupted, use **"Download Recovery File (No API Key)"** or **"Resume"** to avoid paying twice for completed work.
6. **Step 6｜Navigate TOC & Export Markdown**: Use the collapsible **Table of Contents** bar at the top of the preview to jump between chapters, then download the `.md` file for Notion, Obsidian, Typora, or HackMD.

---

### Option 3: Run & Package from Source (Developers — Required Tools & Setup)

#### 1. Install Required Prerequisites

| Tool | Required Version | How to Install |
| --- | --- | --- |
| **Git** | Latest stable | Windows: `winget install Git.Git` / macOS: `xcode-select --install` / Ubuntu: `sudo apt install git` |
| **Node.js** | **`>= 22.13.0`** | Download LTS from [nodejs.org](https://nodejs.org/), or run `winget install OpenJS.NodeJS.LTS` / `brew install node@22` |
| **pnpm** | `11.x` (managed via `packageManager`) | After installing Node.js, run `corepack enable` to activate the exact pinned version |
| **FFmpeg** | Bundled (**no manual install needed**) | Installed automatically via `ffmpeg-static` with zero PATH configuration |
| **JDK 17 + Android SDK** | Only if building Android APK locally | **Not required** for web or desktop development; install Temurin JDK 17 + Android Studio / Command-line Tools only if compiling `android/` |

#### 2. Clone, Install Dependencies & Run

```bash
# 1. Clone repository and install dependencies
git clone https://github.com/WangBens/NKUST_iAI_Note-tools.git
cd NKUST_iAI_Note-tools
corepack enable
pnpm install

# 2. Launch Desktop App (builds frontend and opens native Electron window)
pnpm run electron:dev

# 3. Or run in Web Dev Mode (requires two terminals)
pnpm run bridge   # Terminal 1: Audio & LLM Bridge (:4175)
pnpm run dev      # Terminal 2: Frontend Web UI (:3000)

# 4. Run all 121 automated tests (offline mock server, zero API quota used)
pnpm run test

# 5. Package Desktop Installers locally (outputs to release/)
pnpm run electron:build
```

#### 3. Offline Mock Mode (Zero iAI Quota Consumed)

```bash
# Terminal 1: Start local mock iAI server (127.0.0.1:4174)
pnpm run mock

# Terminal 2: Start dev server
pnpm run dev
```

Open `http://localhost:3000/?testMode=1` and enter `test-valid-key` to experience the full 6-step workflow offline.

#### 4. Mobile & Tablet Browser Access (iOS / Android)

The web UI supports responsive layouts (RWD). Connect to the hosted site or run the service on your own computer/Ubuntu server (via LAN, Tailscale, or Cloudflare Tunnel), open the URL in your mobile browser, and tap **"Add to Home Screen"** for a full-screen app-like experience.

---

## 📄 License

This project is released under the [MIT License](./LICENSE). Anyone is free to use, modify, and distribute it.
