#!/usr/bin/env bash
set -euo pipefail

# Builds a minimal, Audio-Only FFmpeg binary (~3-4 MB) tailored strictly for
# NKUST iAI Note Tools:
#   Inputs:  .mp3, .m4a (AAC/ALAC), .wav (PCM)
#   Output:  mono 16 kHz / 32 kbps MP3 split into 180s segments
#   Video:   completely disabled (zero video codecs/filters)
#
# Usage:
#   ./scripts/build-ffmpeg-audio-only.sh <target-triple> [output-dir]
# Example triples:
#   x86_64-unknown-linux-gnu
#   aarch64-apple-darwin
#   x86_64-pc-windows-msvc

TARGET_TRIPLE="${1:?Usage: $0 <target-triple> [output-dir]}"
OUT_DIR="${2:-src-tauri/binaries}"
FFMPEG_VERSION="${FFMPEG_VERSION:-7.1.1}"

EXT=""
if [[ "$TARGET_TRIPLE" == *windows* ]]; then
  EXT=".exe"
fi

mkdir -p "$OUT_DIR"
OUT_BIN="${OUT_DIR}/ffmpeg-${TARGET_TRIPLE}${EXT}"

if [[ -f "$OUT_BIN" && "${FORCE_REBUILD:-0}" != "1" ]]; then
  echo "Cached audio-only FFmpeg already exists: $OUT_BIN"
  ls -lh "$OUT_BIN"
  exit 0
fi

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

echo "Downloading FFmpeg ${FFMPEG_VERSION}..."
curl -fsSL "https://ffmpeg.org/releases/ffmpeg-${FFMPEG_VERSION}.tar.xz" -o "${WORK_DIR}/ffmpeg.tar.xz"
tar -xf "${WORK_DIR}/ffmpeg.tar.xz" -C "$WORK_DIR"
SRC_DIR="${WORK_DIR}/ffmpeg-${FFMPEG_VERSION}"

EXTRA_CFLAGS="-Os"
EXTRA_LDFLAGS=""

if [[ "$TARGET_TRIPLE" == *windows* ]]; then
  # MSYS2 MinGW64 static link (zero external DLL dependencies)
  EXTRA_LDFLAGS="-static -static-libgcc -static-libstdc++"
elif [[ "$TARGET_TRIPLE" == *apple-darwin* ]]; then
  BREW_PREFIX="$(brew --prefix lame 2>/dev/null || echo /opt/homebrew/opt/lame)"
  EXTRA_CFLAGS="${EXTRA_CFLAGS} -I${BREW_PREFIX}/include"
  EXTRA_LDFLAGS="-L${BREW_PREFIX}/lib"
elif [[ "$TARGET_TRIPLE" == *linux* ]]; then
  EXTRA_LDFLAGS="-static-libgcc"
fi

cd "$SRC_DIR"
./configure \
  --prefix="${WORK_DIR}/install" \
  --disable-everything \
  --disable-network \
  --disable-autodetect \
  --disable-doc \
  --disable-ffplay \
  --disable-ffprobe \
  --disable-avdevice \
  --disable-swscale \
  --disable-postproc \
  --disable-debug \
  --enable-small \
  --enable-gpl \
  --enable-protocol=file \
  --enable-demuxer=mp3,mov,wav,flac,ogg \
  --enable-decoder=mp3,mp3float,aac,alac,pcm_s16le,pcm_s16be,pcm_s24le,pcm_s32le,pcm_f32le,pcm_u8,flac,opus \
  --enable-parser=aac,mpegaudio,flac,opus \
  --enable-encoder=libmp3lame \
  --enable-muxer=mp3,segment \
  --enable-filter=aresample \
  --enable-libmp3lame \
  --extra-cflags="${EXTRA_CFLAGS}" \
  --extra-ldflags="${EXTRA_LDFLAGS}"

JOBS="$(nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || echo 4)"
make -j"${JOBS}" ffmpeg"${EXT}"

strip "ffmpeg${EXT}" || true
cp "ffmpeg${EXT}" "${OLDPWD}/${OUT_BIN}"
chmod +x "${OLDPWD}/${OUT_BIN}" || true

echo "Built audio-only FFmpeg successfully:"
ls -lh "${OLDPWD}/${OUT_BIN}"
"${OLDPWD}/${OUT_BIN}" -version | head -n 2
