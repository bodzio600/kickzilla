#!/usr/bin/env bash
# Skleja klipy Higgsfield w finalną rolkę 1080x1920: napisy + plansza końcowa z logo.
set -euo pipefail
cd "$(dirname "$0")"
LOGO=${LOGO:-/root/kickbot-react-fastapi/frontend/public/logo.png}
FONT=/usr/share/fonts/truetype/lato/Lato-Black.ttf
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT

# start|koniec|tekst  (czas w sekundach finalnej rolki)
caps=(
  "0|1.5|Mam dość. Chyba rzucę."
  "1.5|3|Live od 3 godzin. 0 widzów."
  "3|4.6|Miesiąc 1… 2… 5…"
  "9|12|Daj sobie szansę na start"
  "12|13.6|Wyżej na liście = więcej oczu"
  "13.6|16|Wracają chęci"
  "16|19|Nie kończ. Zacznij widocznie."
)
dt=""; i=0
for c in "${caps[@]}"; do
  IFS='|' read -r a b txt <<<"$c"; printf '%s' "$txt" >"$T/c$i.txt"
  dt+=",drawtext=fontfile=$FONT:textfile=$T/c$i.txt:fontsize=66:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=24:x=(w-tw)/2:y=h*0.72-th:enable='between(t,$a,$b)'"
  i=$((i+1))
done
printf 'Zacznij widocznie' >"$T/cta.txt"; printf 'kickpulse.dev' >"$T/url.txt"

V="scale=1080:1920:flags=lanczos,fps=30,setsar=1,format=yuv420p"
A="aresample=44100,aformat=channel_layouts=stereo"
ffmpeg -v error -y \
  -i 01-problem_ujecia1-5_8s.mp4 -i 02-zwrot_ujecia6-9_10s.mp4 -loop 1 -t 3 -i "$LOGO" \
  -f lavfi -t 3 -i "color=c=0x0b1220:s=1080x1920:r=30" -f lavfi -t 3 -i anullsrc=r=44100:cl=stereo \
  -i audio/sad-pad.mp3 -i audio/beat.mp3 -i audio/riser.mp3 -i audio/ping.mp3 \
  -i audio/clock.mp3 -i audio/tap.mp3 -i audio/logo-hit.mp3 -i audio/counter.mp3 -i audio/whoosh.mp3 -i audio/sigh.mp3 \
  -filter_complex "
    [0:v]$V,tpad=stop_mode=clone:stop_duration=1[v0];
    [0:a]$A,afade=t=out:st=7:d=1,apad=pad_dur=1[a0];
    [1:v]$V[v1]; [1:a]$A,afade=t=out:st=9:d=1[a1];
    [2:v]scale=960:-1,format=rgba[lg];
    [3:v][lg]overlay=(W-w)/2:(H-h)/2-200,
      drawtext=fontfile=$FONT:textfile=$T/cta.txt:fontsize=84:fontcolor=white:x=(w-tw)/2:y=h/2+120,
      drawtext=fontfile=$FONT:textfile=$T/url.txt:fontsize=64:fontcolor=0x00e78a:x=(w-tw)/2:y=h/2+250,
      fade=t=in:d=0.4,setsar=1,format=yuv420p[v2];
    [v0][a0][v1][a1][v2][4:a]concat=n=3:v=1:a=1[cv][ca];
    [cv]null${dt}[outv];
    [ca]volume=0.35[sfx];
    [5:a]$A,atrim=0:9.5,volume=2.2,afade=t=in:d=0.5,afade=t=out:st=8:d=1.5[sad];
    [6:a]$A,atrim=0:13,volume=1.2,afade=t=in:d=2.5,afade=t=out:st=11.5:d=1.5,adelay=9000:all=1[beat];
    [7:a]$A,volume=2.5,adelay=9000:all=1[rise];
    [8:a]$A,volume=2.5,adelay=13500:all=1[ping];
    [9:a]$A,atrim=0:3.2,volume=3.5,afade=t=out:st=2.6:d=0.6,adelay=1500:all=1[clock];
    [10:a]$A,atrim=0:0.6,volume=2,adelay=11500:all=1[tap];
    [11:a]$A,volume=1.3,adelay=17300:all=1[hit];
    [12:a]$A,atrim=0:1.8,volume=1.2,afade=t=out:st=1.4:d=0.4,adelay=12000:all=1[cnt];
    [13:a]$A,volume=1.5,asplit[w1][w2]; [w1]adelay=2700:all=1[wa]; [w2]adelay=8700:all=1[wb];
    [14:a]$A,volume=0.9,adelay=5200:all=1[sigh];
    [sfx][sad][beat][rise][ping][clock][tap][hit][cnt][wa][wb][sigh]amix=inputs=12:normalize=0:duration=first,alimiter=limit=0.9[outa]" \
  -map "[outv]" -map "[outa]" -c:v libx264 -crf 18 -preset medium -c:a aac -b:a 192k -movflags +faststart \
  rolka-final_9x16.mp4
echo "ok: $(ffprobe -v error -show_entries format=duration -of csv=p=0 rolka-final_9x16.mp4)s"
