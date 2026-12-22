#!/bin/bash
# QA one clip: duration / size / codec, black frames (blackdetect), and a 6-frame contact sheet next to it in /tmp.
# usage: scripts/qa/clips/check.sh docs/clips/<n>-<slug>-16x9.mp4 [sheet.jpg]
f=$1; sheet=${2:-/tmp/$(basename "$f" .mp4)-sheet.jpg}
ffprobe -v error -select_streams v:0 -show_entries stream=codec_name,pix_fmt,width,height,r_frame_rate:format=duration,size -of default=nw=1 "$f" | tr '\n' ' '; echo
echo "faststart: $(head -c 200 "$f" | grep -c moov) (1 = moov before mdat)"
ffmpeg -hide_banner -nostats -i "$f" -vf blackdetect=d=0.05:pix_th=0.08 -an -f null - 2>&1 | grep -o "black_start.*" || echo "no black segments"
d=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$f")
w=$(ffprobe -v error -select_streams v:0 -show_entries stream=width -of csv=p=0 "$f")
args=(); for k in 0 1 2 3 4 5; do t=$(awk -v d="$d" -v k=$k 'BEGIN{printf "%.3f", d*(k*2+1)/12}'); args+=(-ss "$t" -i "$f"); done
if [ "$w" -gt 1100 ]; then lay="0_0|w0_0|w0+w1_0|0_h0|w0_h0|w0+w1_h0"; sc=2880:-1; else lay="0_0|w0_0|w0+w1_0|w0+w1+w2_0|w0+w1+w2+w3_0|w0+w1+w2+w3+w4_0"; sc=2700:-1; fi
ffmpeg -loglevel error -y "${args[@]}" -filter_complex "[0:v:0][1:v:0][2:v:0][3:v:0][4:v:0][5:v:0]xstack=inputs=6:layout=$lay,scale=$sc" -frames:v 1 "$sheet"
echo "sheet: $sheet"
