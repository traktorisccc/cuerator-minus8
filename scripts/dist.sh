#!/bin/bash
# Cuerator: viens .dmg visiem (0.9.5). Logo pēc noklusējuma — Cuerator; savu logo katrs ieliek rīkā
# (Iestatījumi → Autors), tas redzams rīkā un klienta lapā. Lietotnes ikona — Cuerator (launcher/Cuerator.icns).
# Apple Silicon (arm64).
# Bez Apple sertifikāta: ad-hoc paraksts (mac.identity "-"). Kolēģim pirmo reizi: Sistēmas iestatījumi →
# Privātums un drošība → "Atvērt tik un tā" (macOS 15+; agrāk — labais klikšķis → Atvērt).
#
# Palaišana uz Mac Terminālī, Cuerator-app mapē:
#   npm install      (vienreiz — ielādē electron-builder)
#   npm run dist
set -euo pipefail
cd "$(dirname "$0")/.."
V=$(node -p "require('./package.json').version")
[ -d node_modules/electron-builder ] || { echo "Nav electron-builder — vispirms: npm install"; exit 1; }
[ -x node_modules/ffmpeg-static/ffmpeg ] || { echo "Nav ffmpeg (node_modules/ffmpeg-static) — npm install"; exit 1; }

build() { # $1 būves mape dist/<…>, $2 .dmg nosaukums
  echo; echo "=== Cuerator $V ==="
  rm -rf "dist/$1"
  npx electron-builder --mac dmg --arm64 --publish never \
    -c.directories.output="dist/$1" \
    -c.dmg.artifactName="$2"
  local app="dist/$1/mac-arm64/Cuerator.app"
  [ -x "$app/Contents/Resources/app/node_modules/ffmpeg-static/ffmpeg" ] || { echo "KĻŪDA: lietotnē nav ffmpeg"; exit 1; }
  [ -x "$app/Contents/Resources/app/node_modules/@ffprobe-installer/darwin-arm64/ffprobe" ] || { echo "KĻŪDA: lietotnē nav ffprobe (@ffprobe-installer/darwin-arm64)"; exit 1; }
  # 0.9.4 (K5): visi Mach-O faili lietotnē (ffmpeg, ffprobe, Electron) — tikai arm64. Ja kāds ir x86_64, būve neiet tālāk.
  local bad=0 f archs
  while IFS= read -r f; do
    file -b "$f" | grep -q "Mach-O" || continue
    archs=$(lipo -archs "$f" 2>/dev/null || echo "?")
    [ "$archs" = "arm64" ] || { echo "KĻŪDA: $f ir $archs (gaidīts arm64)"; bad=1; }
  done < <(find "$app" -type f \( -perm -u+x -o -name "*.dylib" -o -name "*.node" -o -name "*.so" \))
  [ "$bad" = 0 ] || exit 1
  echo "arhitektūra: visi Mach-O faili ir arm64"
  codesign --verify --deep --strict "$app" && echo "paraksts (ad-hoc): kārtībā"
  mv -f "dist/$1/$2" "dist/$2"
  echo "gatavs: dist/$2"
}

build build "Cuerator-$V.dmg"
echo
ls -lh dist/*.dmg
echo "Atver \"Cuerator-$V.dmg\" → ievelc Cuerator mapē Programmas (Applications). Savu logo — rīkā: Iestatījumi → Autors."
