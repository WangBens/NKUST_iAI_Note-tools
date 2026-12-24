import { copyFileSync, chmodSync, existsSync, mkdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { execSync } from "node:child_process";

const rootDir = resolve(import.meta.dirname, "..");
const binariesDir = join(rootDir, "src-tauri", "binaries");

function detectTargetTriple() {
  if (process.env.TAURI_TARGET_TRIPLE) {
    return process.env.TAURI_TARGET_TRIPLE.trim();
  }
  const { platform, arch } = process;
  if (platform === "win32") {
    return arch === "arm64"
      ? "aarch64-pc-windows-msvc"
      : "x86_64-pc-windows-msvc";
  }
  if (platform === "darwin") {
    return arch === "arm64"
      ? "aarch64-apple-darwin"
      : "x86_64-apple-darwin";
  }
  return arch === "arm64"
    ? "aarch64-unknown-linux-gnu"
    : "x86_64-unknown-linux-gnu";
}

function findLocalFfmpeg() {
  if (process.env.FFMPEG_BIN && existsSync(process.env.FFMPEG_BIN)) {
    return process.env.FFMPEG_BIN;
  }
  const exe = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
  const staticCandidate = join(rootDir, "node_modules", "ffmpeg-static", exe);
  if (existsSync(staticCandidate)) {
    return staticCandidate;
  }
  try {
    const cmd = process.platform === "win32" ? "where ffmpeg" : "which ffmpeg";
    const found = execSync(cmd, { encoding: "utf8" }).split(/\r?\n/)[0]?.trim();
    if (found && existsSync(found)) return found;
  } catch {
    /* not on PATH */
  }
  return null;
}

const triple = detectTargetTriple();
const ext = triple.includes("windows") ? ".exe" : "";
const dest = join(binariesDir, `ffmpeg-${triple}${ext}`);

mkdirSync(binariesDir, { recursive: true });

if (existsSync(dest) && process.env.FORCE_OVERWRITE !== "1") {
  const mb = (statSync(dest).size / (1024 * 1024)).toFixed(2);
  console.log(`[sidecar] Using existing FFmpeg sidecar: ${dest} (${mb} MB)`);
  process.exit(0);
}

const source = findLocalFfmpeg();
if (!source) {
  console.error(
    "[sidecar] No FFmpeg binary found. Run scripts/build-ffmpeg-audio-only.sh or set FFMPEG_BIN.",
  );
  process.exit(1);
}

copyFileSync(source, dest);
if (process.platform !== "win32") {
  chmodSync(dest, 0o755);
}
const mb = (statSync(dest).size / (1024 * 1024)).toFixed(2);
console.log(`[sidecar] Staged FFmpeg sidecar from ${source} -> ${dest} (${mb} MB)`);
if (Number(mb) > 15) {
  console.warn(
    `[sidecar] Note: local dev binary is ${mb} MB (full ffmpeg). Release CI uses scripts/build-ffmpeg-audio-only.sh (~3-4 MB audio-only build).`,
  );
}
