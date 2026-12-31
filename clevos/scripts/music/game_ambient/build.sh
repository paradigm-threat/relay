#!/bin/sh
# Compile the helpers of scan.py and pace.py into ~/.cache/clevos-game-ambient. Uses the player's own Game Music Emu,
# so songs are measured as people hear them. Usage: build.sh [path to game-music-emu/gme]
set -e
cd "$(dirname "$0")"
G=${1:-$HOME/dev/clevertree-components-main/crates/ct-music-player/vendor/game-music-emu/gme}
OUT=$HOME/.cache/clevos-game-ambient
mkdir -p "$OUT"
FLAGS="-O2 -w -include nolog.h -DVGM_YM2612_GENS -DHAVE_ZLIB_H -I$G"
SRC=$(ls "$G"/*.cpp | grep -v -e Ym2612_Nuked -e Ym2612_MAME)
g++ $FLAGS -o "$OUT/render" render.cpp $SRC -lz
# chip_trace.cpp includes the Game Boy emulator's source to watch its registers.
g++ $FLAGS -o "$OUT/chip_trace" chip_trace.cpp $(echo "$SRC" | grep -v -e Gbs_Emu -e Gb_Cpu) -lz
g++ -O3 -march=native -shared -fPIC -o "$OUT/fastmed.so" fastmed.cpp
