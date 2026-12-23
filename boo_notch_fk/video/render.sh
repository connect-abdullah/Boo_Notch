#!/bin/bash
# Renders the promo, the website's card clips and their poster images. Run from this folder: ./render.sh
set -euo pipefail
cd "$(dirname "$0")"
site=../public
b=$(mktemp -d)
trap 'rm -rf "$b"' EXIT
npx remotion bundle --out-dir "$b" --log=error
clips="focus meeting insights awake music claude limits files yours pair quiet reminders"
stills="open insights awake meet music claude limits files yours pair quiet reminders"
for id in $stills; do npx remotion still "$b" "Frame-$id" "$site/images/$id.png" --log=error; done
for id in $clips; do npx remotion render "$b" "Clip-$id" "$site/videos/$id.mp4" --muted --crf=23 --log=error; done
npx remotion render "$b" BooPromo out/boo-promo.mp4 --crf=24 --log=error # under 10 MB, the most GitHub takes for a README video
ffmpeg -v error -y -i out/boo-promo.mp4 -an -c:v libx264 -preset slow -crf 27 -pix_fmt yuv420p -movflags +faststart "$site/videos/hero.mp4"
ffmpeg -v error -y -ss 9 -i out/boo-promo.mp4 -frames:v 1 -vf scale=1344:-1 -q:v 4 "$site/images/hero-poster.jpg"
