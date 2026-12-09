#!/usr/bin/env bash
# Rebuilds the sample pictures the screens show (app/public/sample-media, git-ignored).
#
# The pictures are derived from the demo render set kept with Sthyra Studios on the studio Mac.
# They never enter the repository, so run this once after a fresh clone.
#
#   app/scripts/make-sample-media.sh [seed-folder] [output-folder]
#
# seed-folder   holds day-a.jpg, dusk-a.jpg, night-a.jpg, dawn-a.jpg, clay-a.jpg, sketch-a.jpg,
#               day-b.jpg, dusk-b.jpg, night-b.jpg, day-c.jpg, dusk-c.jpg, sketch-c.jpg
#               (default: ~/Desktop/Sthyra Studios/sthyra-studios/tools/local/seed/pictures)
# output-folder default: app/public/sample-media
#
# Needs ImageMagick 7 (`magick`). Without the pictures the app still runs: each one shows a neutral placeholder.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
seed="${1:-$HOME/Desktop/Sthyra Studios/sthyra-studios/tools/local/seed/pictures}"
out="${2:-$here/../public/sample-media}"

command -v magick >/dev/null || { echo "ImageMagick 7 (magick) is not installed." >&2; exit 1; }

renders=(day-a dusk-a night-a dawn-a clay-a sketch-a day-b dusk-b night-b day-c dusk-c sketch-c)
for name in "${renders[@]}"; do
  [ -f "$seed/$name.jpg" ] || { echo "Missing $seed/$name.jpg" >&2; exit 1; }
done

mkdir -p "$out"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# r01–r12: towers (day, dusk, night, dawn, clay, sketch), villa (day, dusk, night), clubhouse (day, dusk, sketch)
i=1
for name in "${renders[@]}"; do
  magick "$seed/$name.jpg" -resize 1600x900 -quality 84 "$out/$(printf 'r%02d' "$i").jpg"
  i=$((i + 1))
done

# chg-0147: the towers' west facade, terracotta before and travertine after (same crop).
magick "$seed/day-a.jpg" -crop 1600x1200+1500+180 +repage -resize 1200x900 -quality 88 "$out/ba-before.jpg"
# The cladding is the red-orange, saturated part of the picture.
magick "$out/ba-before.jpg" -colorspace HSL -channel R -separate +channel -fx 'u<0.10?1:0' "$work/hue.png"
magick "$out/ba-before.jpg" -colorspace HSL -channel G -separate +channel -threshold 22% "$work/sat.png"
magick "$work/hue.png" "$work/sat.png" -compose multiply -composite -blur 0x1.2 "$work/mask.png"
magick "$out/ba-before.jpg" -modulate 120,40,100 -fill '#e2cfa9' -colorize 34% "$work/stone.jpg"
magick "$out/ba-before.jpg" "$work/stone.jpg" "$work/mask.png" -composite -quality 88 "$out/ba-after.jpg"

# The worked example's reference photo: a honed travertine wall, close.
magick "$seed/day-b.jpg" -crop 860x520+2380+930 +repage -resize 900x -quality 88 "$out/ref-travertine.jpg"

# chg-0061: the villa's soffit, dark stain before and natural oak after (same crop).
magick "$seed/day-b.jpg" -crop 1600x1200+1120+330 +repage -resize 1200x900 -quality 88 "$out/ba2-after.jpg"
magick "$out/ba2-after.jpg" -colorspace HSL -channel R -separate +channel -fx '(u>0.045&&u<0.125)?1:0' "$work/hue2.png"
magick "$out/ba2-after.jpg" -colorspace HSL -channel G -separate +channel -threshold 38% "$work/sat2.png"
magick "$out/ba2-after.jpg" -colorspace HSL -channel B -separate +channel -fx '(u>0.22&&u<0.78)?1:0' "$work/light2.png"
magick "$work/hue2.png" "$work/sat2.png" -compose multiply -composite "$work/light2.png" -compose multiply -composite \
  \( -size 1200x900 xc:black -fill white -draw "rectangle 0,150 1200,430" \) -compose multiply -composite -blur 0x1.2 "$work/mask2.png"
magick "$out/ba2-after.jpg" -modulate 52,70,97 "$work/dark2.jpg"
magick "$out/ba2-after.jpg" "$work/dark2.jpg" "$work/mask2.png" -composite -quality 88 "$out/ba2-before.jpg"

echo "Wrote $(find "$out" -maxdepth 1 -name '*.jpg' | wc -l | tr -d ' ') pictures to $out"
