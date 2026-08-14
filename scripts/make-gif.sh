#!/usr/bin/env bash
#
# Turn a screen capture into the README GIF, at a size worth committing.
#
# The capture comes from Playwright (scripts say `pnpm capture:demo`), which
# writes WebM. ffmpeg reads that as happily as it reads MP4, so this script
# takes either.
#
# Two things decide whether the result looks smooth, and neither is the
# recorder:
#
#   1. Frame timing. GIF stores per-frame delay as an integer number of
#      hundredths of a second, so only rates that divide 100 play evenly. 25fps
#      is exactly 4cs and 20fps exactly 5cs; 30fps is 3.33cs, gets rounded
#      frame by frame, and visibly stutters. This script refuses a rate that
#      does not divide 100 rather than letting it degrade quietly.
#
#   2. Palette. A single global palette over a repainting panel bands badly, so
#      this is the standard two pass: measure the palette, then apply it.
#
# Whatever comes out of here lives in git history permanently, so the size
# budget is enforced rather than suggested. Over budget is a failure with the
# two knobs printed, not a smaller file produced behind your back.
#
# Usage:
#   scripts/make-gif.sh docs/media/demo.webm
#   scripts/make-gif.sh docs/media/demo.webm docs/media/demo.gif
#   scripts/make-gif.sh capture.webm --width 760 --fps 20
#   scripts/make-gif.sh capture.webm --budget 0        # disable the check

set -euo pipefail

cd "$(dirname "$0")/.."

# --- Defaults -----------------------------------------------------------------
#
# The side panel is captured at 400px wide, and 400 is what gets encoded.
# Scaling a 400px source up to 800 adds no detail — every added pixel is
# interpolated — while roughly quadrupling the pixel count the palette has to
# cover. The first run of this script did exactly that and produced 12.9 MB of
# upsampled panel. 5 MB is the point past which a clone starts paying for the
# demo; a judgement call, not a platform limit.

FPS=20
WIDTH=400
BUDGET=5000000
COLORS=128
OUT=docs/media/demo.gif

note() { printf '  %-6s %s\n' "$1" "$2"; }

# Bytes at a unit that says something. A 26 KB result printed as "0.0 MB" is an
# instrument reporting a number it cannot justify.
human() {
  awk -v b="$1" 'BEGIN {
    if (b >= 1000000) printf "%.1f MB", b / 1000000
    else printf "%.0f KB", b / 1000
  }'
}

die() {
  echo
  note FAIL "$1"
  echo
  exit 1
}

# --- 1. Arguments -------------------------------------------------------------

IN=""
out_set=0

while [ $# -gt 0 ]; do
  case "$1" in
    --fps) FPS="$2"; shift 2 ;;
    --width) WIDTH="$2"; shift 2 ;;
    --colors) COLORS="$2"; shift 2 ;;
    --budget) BUDGET="$2"; shift 2 ;;
    -h|--help) sed -n '2,30p' "$0" | sed 's/^# \?//'; exit 0 ;;
    -*) die "unknown option: $1" ;;
    *)
      if [ -z "$IN" ]; then IN="$1"
      elif [ "$out_set" -eq 0 ]; then OUT="$1"; out_set=1
      else die "unexpected argument: $1"
      fi
      shift ;;
  esac
done

[ -n "$IN" ] || die "usage: scripts/make-gif.sh <capture.webm|capture.mp4> [output.gif]"
[ -f "$IN" ] || die "no such file: $IN — run 'pnpm capture:demo' first"

for tool in ffmpeg ffprobe; do
  command -v "$tool" >/dev/null 2>&1 || die "$tool is not on PATH"
done

# The rule from the header, enforced where it can rot loudly.
if [ $((100 % FPS)) -ne 0 ]; then
  die "fps must divide 100 evenly (10, 20, 25, 50) — $FPS rounds unevenly and stutters"
fi

echo
echo "make-gif: $IN -> $OUT"
echo

# --- 2. What is being encoded -------------------------------------------------
#
# Reported before the work rather than after it, so a mis-aimed capture is
# caught in the second it takes to read a line, not the minute it takes to
# encode one.

probe=$(ffprobe -v error -select_streams v:0 \
  -show_entries stream=width,height -show_entries format=duration \
  -of default=noprint_wrappers=1:nokey=1 "$IN")
src_w=$(sed -n 1p <<<"$probe")
src_h=$(sed -n 2p <<<"$probe")
duration=$(sed -n 3p <<<"$probe")

note in "${src_w}x${src_h}, $(printf '%.1f' "$duration")s"
note out "${WIDTH}px wide, ${FPS}fps"

# Not a failure — a long GIF is a choice, and sometimes the right one. But the
# README take is 8-12s, and past that most people scroll away mid-loop.
if awk "BEGIN { exit !($duration > 14) }"; then
  note warn "$(printf '%.1f' "$duration")s is long for a README loop — 8-12s holds attention"
fi

# --- 3. The two passes --------------------------------------------------------
#
# stats_mode=diff weights the palette toward pixels that actually change, so
# colours are spent on the findings appearing rather than on the static header
# above them. diff_mode=rectangle then confines each written frame to the region
# that changed, which is what makes a mostly-still capture compress at all.
#
# dither=bayer over ffmpeg's default floyd_steinberg is the counterintuitive
# one: error diffusion looks better in a single still and is much worse here,
# because it reshuffles pixels across the whole frame every frame and destroys
# the interframe compression the two flags above just bought.

FILTER="fps=${FPS},scale=${WIDTH}:-1:flags=lanczos"

palette=$(mktemp -t agentsafe-palette-XXXXXX.png)
trap 'rm -f "$palette"' EXIT

mkdir -p "$(dirname "$OUT")"

# The panel is a flat, light UI with a small accent range — far fewer than 256
# distinct colours — so a 128-colour palette costs nothing visually and takes
# real bytes off the encode.
ffmpeg -v error -y -i "$IN" \
  -vf "${FILTER},palettegen=stats_mode=diff:max_colors=${COLORS}" \
  "$palette"
note ok "palette measured (${COLORS} colours)"

ffmpeg -v error -y -i "$IN" -i "$palette" \
  -lavfi "${FILTER}[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle" \
  -loop 0 \
  "$OUT"
note ok "encoded"

# --- 4. The budget ------------------------------------------------------------

size=$(wc -c <"$OUT")
actual=$(human "$size")

echo
if [ "$BUDGET" -gt 0 ] && [ "$size" -gt "$BUDGET" ]; then
  note FAIL "$actual exceeds the $(human "$BUDGET") budget"
  echo
  echo "  This file would sit in git history for good. Two knobs, in the order"
  echo "  that costs the demo least:"
  echo
  echo "    --width $((WIDTH - 120))    smaller frame, same motion   (size scales ~quadratically)"
  echo "    --fps 10        still divides 100, still reads as smooth"
  echo
  echo "  Trimming dead time off the capture beats both. Leave --budget alone"
  echo "  unless you have decided the bytes are worth it."
  echo
  exit 1
fi

note ok "$actual"
echo
echo "wrote $OUT"
echo
