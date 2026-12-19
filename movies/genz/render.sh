#!/usr/bin/env bash
# Rolka Gen Z: klip HeyGen (POV) + przebitki z Higgsfield + napisy TikTok + plansza KickPulse.
set -euo pipefail
cd "$(dirname "$0")"
LOGO=${LOGO:-/root/kickbot-react-fastapi/frontend/public/logo.png}
FONT=/usr/share/fonts/truetype/lato/Lato-Black.ttf
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT

# start|koniec|kolor|tekst — czasy wzięte z transkrypcji mowy (faster-whisper)
caps=(
  "0|1.2|white|POV: TRZECIA GODZINA"
  "1.2|2.46|white|STREAMA, A LICZNIK"
  "2.46|3.02|white|DALEJ POKAZUJE"
  "3.02|4.4|0xff3b3b|ZERO."
  "4.44|5.2|white|CZAT?"
  "5.24|5.88|white|PUSTY."
  "5.88|6.54|white|NAWET ZIOMEK"
  "6.54|7.1|white|NIE WBIŁ"
  "7.16|8.08|white|WIĘC ODPALIŁEM"
  "8.08|9.4|0x00e78a|KICKPULSE"
  "9.4|10.18|white|I KANAŁ POSZEDŁ"
  "10.18|11|white|W GÓRĘ LISTY"
  "12.4|12.88|white|I KTOŚ"
  "12.88|13.8|white|W KOŃCU NAPISAŁ:"
  "13.86|15|0xfcd34d|„YO, CO TO ZA GRA?”"
)
dt=""; i=0
for c in "${caps[@]}"; do
  IFS='|' read -r a b col txt <<<"$c"; printf '%s' "$txt" >"$T/c$i.txt"
  dt+=",drawtext=fontfile=$FONT:textfile=$T/c$i.txt:fontsize=78:fontcolor=$col:borderw=8:bordercolor=black:x=(w-tw)/2:y=h*0.66:enable='between(t,$a,$b)'"
  i=$((i+1))
done
printf 'Nie streamuj do ściany' >"$T/cta.txt"; printf 'kickpulse.dev' >"$T/url.txt"

V="scale=1080:1920:flags=lanczos:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,setsar=1,format=yuv420p"
A="aresample=44100,aformat=channel_layouts=stereo"
ffmpeg -v error -y \
  -i heygen-pov_15s.mp4 -i ../02-zwrot_ujecia6-9_10s.mp4 -loop 1 -t 3 -i "$LOGO" \
  -f lavfi -t 3 -i "color=c=0x0b1220:s=1080x1920:r=30" \
  -i audio/beat.mp3 -i audio/scratch.mp3 -i audio/ping.mp3 -i audio/whoosh.mp3 \
  -filter_complex "
    [0:v]split[h1][h2]; [1:v]split[b1][b2];
    [h1]trim=0:8.1,setpts=PTS-STARTPTS,$V[s1];
    [b1]trim=1.5:2.8,setpts=PTS-STARTPTS,$V[s2];
    [b2]trim=3.0:4.6,setpts=PTS-STARTPTS,$V[s3];
    [h2]trim=11:15,setpts=PTS-STARTPTS,$V[s4];
    [2:v]scale=960:-1,format=rgba[lg];
    [3:v][lg]overlay=(W-w)/2:(H-h)/2-200,
      drawtext=fontfile=$FONT:textfile=$T/cta.txt:fontsize=84:fontcolor=white:x=(w-tw)/2:y=h/2+120,
      drawtext=fontfile=$FONT:textfile=$T/url.txt:fontsize=64:fontcolor=0x00e78a:x=(w-tw)/2:y=h/2+250,
      fade=t=in:d=0.3,setsar=1,format=yuv420p[s5];
    [s1][s2][s3][s4][s5]concat=n=5:v=1:a=0[cv];
    [cv]null${dt}[outv];
    [0:a]$A,atrim=0:15,apad=pad_dur=3[voice];
    [4:a]$A,atrim=0:14.6,adelay=3400:all=1,volume='if(gte(t,15),1.4,0.28)':eval=frame,afade=t=out:st=17:d=1[beat];
    [5:a]$A,volume=1.5,adelay=3300:all=1[scr];
    [6:a]$A,volume=2.5,adelay=12200:all=1[ping];
    [7:a]$A,volume=1.5,asplit[w1][w2]; [w1]adelay=7800:all=1[wa]; [w2]adelay=10700:all=1[wb];
    [voice][beat][scr][ping][wa][wb]amix=inputs=6:normalize=0:duration=first,alimiter=limit=0.9[outa]" \
  -map "[outv]" -map "[outa]" -t 18 -c:v libx264 -crf 18 -preset medium -c:a aac -b:a 192k -movflags +faststart \
  rolka-genz_9x16.mp4
echo "ok: $(ffprobe -v error -show_entries format=duration -of csv=p=0 rolka-genz_9x16.mp4)s"
