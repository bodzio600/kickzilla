document.querySelector('.calc').addEventListener('submit', event => event.preventDefault());
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmt = n => n.toLocaleString('en-US');

// reveal + stagger + counters
const io = new IntersectionObserver(es => es.forEach(e => {
  if (!e.isIntersecting) return;
  const sib = [...e.target.parentElement.children].filter(c => c.classList.contains('rv'));
  e.target.style.transitionDelay = sib.indexOf(e.target) * 70 + 'ms';
  e.target.classList.add('on'); io.unobserve(e.target);
  e.target.querySelectorAll('[data-to]').forEach(count);
}), {threshold: .15});
document.querySelectorAll('.rv').forEach(el => io.observe(el));
function count(el){
  const to = +el.dataset.to, dec = +(el.dataset.dec || 0), suf = el.dataset.suf || '', t0 = performance.now(), d = reduce ? 0 : 1400;
  (function f(t){ const p = d ? Math.min((t - t0) / d, 1) : 1;
    el.textContent = (to * (1 - Math.pow(1 - p, 3))).toFixed(dec) + suf; if (p < 1) requestAnimationFrame(f); })(t0);
}

// kick-style stream mock: viewers, chat with badges + kaiju emotes, follow alerts
const views = document.getElementById('views'), feed = document.getElementById('feed'), kkTime = document.getElementById('kkTime'),
      alertBox = document.getElementById('alert'), alertName = document.getElementById('alertName');
const EM = {KEKZ:'kekz', ZillaShock:'shock', ZillaCry:'cry', ZillaRage:'rage', ZillaLove:'love', ZillaSleep:'sleep', ZillaCool:'cool', ZillaHype:'hype'};
const emo = t => t.replace(/\b(KEKZ|ZillaShock|ZillaCry|ZillaRage|ZillaLove|ZillaSleep|ZillaCool|ZillaHype)\b/g, m => `<img class="em" src="assets/emotes/${EM[m]}.png" alt="${m}" title="${m}">`);
const SW = '<span class="bd mod"><svg viewBox="0 0 24 24"><path d="M14 3l7 0 0 7-9 9-3-3-3 3-2-2 3-3-3-3z"/></svg></span>';
const OK = '<span class="bd ok"><svg viewBox="0 0 24 24"><path d="M12 1l3 2.2 3.7-.2 1.1 3.5 3 2.2-1.2 3.5 1.2 3.5-3 2.2-1.1 3.5-3.7-.2L12 23l-3-2.2-3.7.2-1.1-3.5-3-2.2 1.2-3.5L1.2 8.7l3-2.2L5.3 3l3.7.2z"/></svg></span>';
const sub = (n, c) => `<span class="bd" style="background:${c}">${n}</span>`;
const VIP = '<span class="bd vip"><svg viewBox="0 0 24 24"><path d="M6 3h12l4 6-10 12L2 9z"/></svg></span>';
const OG = '<span class="bd og">OG</span>';
// [badges, name, color, text]
const chat = [
  [sub(20,'#ff7ab6'), 'norbi_kaiju', '#ff5b5b', 'ZillaShock'],
  [sub(43,'#53fc18') + OG, 'kama5226', '#4fd1c5', 'ZillaShock ZillaShock'],
  ['', 'pixel_oni', '#ff6bd6', 'that billboard is HUGE ZillaShock'],
  [VIP, 'mothra_main', '#ffd166', 'go left, the ramen place is there'],
  [SW + OK, 'ZillaBot', '#53fc18', 'Want a crowd like this? <a>kickzilla.com</a> has a 30 min free trial 🦖'],
  ['', 'kotlet795', '#ff5b5b', 'KEKZ'],
  ['', 'kotlet795', '#ff5b5b', 'KEKZ'],
  [sub(15,'#ffd166'), 'olek_irl', '#7aa2ff', 'rain streams are the best streams ZillaLove'],
  [OG, 'grubgonzola', '#c792ff', 'chat is he lost again KEKZ'],
  [sub(31,'#7dd3fc'), 'oliwcia', '#ff7ab6', 'ZillaLove ZillaLove'],
  ['', 'newguy_77', '#ff8a5b', 'first time here, the vibes are insane ZillaHype'],
  [VIP + sub(8,'#c792ff'), 'kaiju_kev', '#53fc18', 'gifted 5 subs, keep walking ZillaCool'],
  ['', 'lurkzz', '#9ad0ff', 'its 4am and im still here ZillaSleep'],
  [sub(2,'#ffd166'), 'slotbaron', '#ffb21e', 'umbrella guy behind you ZillaRage'],
];
let v = 0, ci = 0, ni = 0, secs = 4*3600 + 12*60 + 9;
function addMsg(){
  const [bd, n, c, t] = chat[ci++ % chat.length], el = document.createElement('div');
  el.className = 'kk-m'; el.innerHTML = `${bd}<span class="u" style="color:${c}">${n}</span>: ${emo(t)}`;
  feed.append(el); if (feed.children.length > 14) feed.firstElementChild.remove();
}
document.getElementById('kkEmb').innerHTML = Object.values(EM).concat(Object.values(EM).slice(0,2)).map(e => `<img src="assets/emotes/${e}.png" alt="">`).join('');
const names = ['tokyo_drift_99','ramen_kaiju','mothra_main','neo_shibuya','atomic_amy','kaiju_kev'];
if (reduce) { views.textContent = fmt(1312); for (let i = 0; i < 9; i++) addMsg(); }
else {
  for (let i = 0; i < 5; i++) addMsg();
  const ramp = setInterval(() => { v = Math.min(1312, v + Math.ceil((1330 - v) / 20)); views.textContent = fmt(v); if (v >= 1312) clearInterval(ramp); }, 90);
  setInterval(addMsg, 1400);
  setInterval(() => { secs++; kkTime.textContent = `${secs/3600|0}:${String(secs/60%60|0).padStart(2,'0')}:${String(secs%60).padStart(2,'0')}`;
    if (v >= 1312) { v += Math.round(Math.random()*6 - 2); views.textContent = fmt(v); } }, 1000);
  setInterval(() => { alertName.textContent = names[ni++ % names.length];
    alertBox.classList.add('on'); setTimeout(() => alertBox.classList.remove('on'), 1800); }, 6000);
}

// arsenal tabs (arrow keys supported)
const tabs = [...document.querySelectorAll('.tabs [role=tab]')];
function pick(t){
  tabs.forEach(x => { const on = x === t; x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1;
    document.getElementById(x.getAttribute('aria-controls')).hidden = !on; });
}
tabs.forEach((t, i) => {
  t.addEventListener('click', () => pick(t));
  t.addEventListener('keydown', e => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return;
    const n = tabs[(i + d + tabs.length) % tabs.length]; pick(n); n.focus();
  });
});

let catalogue=[];
function showPlans(weekly){
 document.querySelectorAll('.bill button').forEach(b=>b.setAttribute('aria-pressed',String((b.dataset.y==='1')===weekly)));
 document.querySelectorAll('.plan').forEach((card,i)=>{
  const plan=catalogue[i];if(!plan)return;
  card.querySelector('[data-p]').textContent='$'+(weekly?plan.weekly:plan.price);
  card.querySelector('.pr small').textContent=weekly?'/7 days':'/30 days';
  card.querySelector('.alloc b').textContent=plan.viewers;
  card.querySelector('a').href='/register?plan='+plan.id+'&days='+(weekly?7:30);
 });
}
fetch('/api/plans').then(r=>r.json()).then(data=>{catalogue=data.plans;showPlans(false);calc()}).catch(()=>{document.querySelector('.bill').hidden=true});
document.querySelectorAll('.bill button').forEach(b=>b.onclick=()=>showPlans(b.dataset.y==='1'));
// promo countdown to next local midnight
const cd = document.getElementById('cd');
(function t(){ const n = new Date(), e = new Date(n); e.setHours(24,0,0,0);
  const s = Math.floor((e - n) / 1000), p = x => String(x).padStart(2,'0');
  cd.textContent = `${p(s/3600|0)}:${p(s/60%60|0)}:${p(s%60)}`; setTimeout(t, 1000); })();

// live streams counter drifts a little
const liveNow = document.getElementById('liveNow'); let ln = 1204;
if (!reduce) setInterval(() => { ln += Math.round(Math.random()*6 - 2); liveNow.textContent = fmt(ln); }, 2500);

// activity ticker (duplicated for seamless loop)
const act = [['nightowl_tv','released','Mega Kaiju'],['mama_mochi','started','Swarm Follows'],['slotbaron','hit','#3 in Slots'],['frag_owl','woke','Roar Chat'],['kaito_fps','hatched','an Egg plan'],['ramen_kaiju','reached','+300 viewers'],['luna_irl','claimed','Atomic King'],['gtarp_dan','got','+58 follows today']];
const row = act.map(([n,v,w]) => `<span>🦖 <b>${n}</b> ${v} <em>${w}</em></span>`).join('');
document.getElementById('ticker').innerHTML = row + row;

// hourly price calculator
const VSTEPS = [10,25,50,75,100,150,200,250,300,400,500,750,1000];
const RATE = .05, FOLLOW = {50: 4, 100: 7, 250: 15};
const cv = document.getElementById('cv'), cvn = document.getElementById('cvn'), chh = document.getElementById('ch3'), chn = document.getElementById('chn'),
      ac = document.getElementById('ac'), af = document.getElementById('af'), packs = document.getElementById('packs'),
      tot = document.getElementById('total'), per = document.getElementById('per'), rcpt = document.getElementById('rcpt'),
      bars = [...document.querySelectorAll('.lvl .threat i')], cls = document.getElementById('cls'), mood = document.getElementById('mood'), tip = document.getElementById('tip');
const ranks = [['Hatchling','sleep'],['Raptor','cool'],['Kaiju','shock'],['Mega Kaiju','rage'],['Atomic King','hype']];
let V = 100, Hh = 3, F = 50, shown = 0, lastLvl = -1;
function price(viewers, hours, chat, follows){ return viewers * hours * RATE * (chat ? 1.3 : 1) + (follows ? FOLLOW[follows] : 0); }
console.assert(price(50,2,false,0) === 5 && Math.abs(price(100,3,true,50) - 23.5) < 1e-9, 'calc price');
const money = n => '$' + n.toFixed(2);
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const fill = r => r.style.setProperty('--p', ((r.value - r.min) / (r.max - r.min) * 100) + '%');
function tween(to){
  const from = shown, t0 = performance.now(), d = reduce ? 0 : 450;
  (function f(t){ const k = d ? Math.min(1, (t - t0) / d) : 1; shown = from + (to - from) * (1 - Math.pow(1 - k, 3));
    tot.textContent = money(shown); if (k < 1) requestAnimationFrame(f); })(t0);
}
function calc(){
  cvn.value = V; chn.value = Hh;
  cv.value = VSTEPS.reduce((bi, s, i) => Math.abs(s - V) < Math.abs(VSTEPS[bi] - V) ? i : bi, 0); chh.value = Hh; fill(cv); fill(chh);
  document.querySelectorAll('#pv button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.v === V));
  document.querySelectorAll('#ph button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.h === Hh));
  packs.hidden = !af.checked;
  document.querySelectorAll('#packs button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.f === F));
  document.getElementById('fpPr').textContent = '+$' + FOLLOW[F];
  const base = V * Hh * RATE, chat = ac.checked ? base * .3 : 0, fol = af.checked ? FOLLOW[F] : 0, total = base + chat + fol;
  tween(total);
  per.textContent = `$${((base + chat) / (V * Hh)).toFixed(3)} per viewer-hour · one-time payment`;
  rcpt.innerHTML = `<li><span>${V} viewers × ${Hh} h</span><b>${money(base)}</b></li>` +
    (ac.checked ? `<li><span>AI chat +30%</span><b>${money(chat)}</b></li>` : '') +
    (af.checked ? `<li><span>${F} follows</span><b>${money(fol)}</b></li>` : '') +
    `<li><span>Delay, ramp, home IPs</span><b style="color:var(--brand)">free</b></li>`;
  const lvl = V < 25 ? 0 : V < 75 ? 1 : V < 200 ? 2 : V < 500 ? 3 : 4;
  bars.forEach((b, i) => b.classList.toggle('on', i <= lvl)); cls.textContent = ranks[lvl][0];
  if (lvl !== lastLvl) { mood.src = `assets/emotes/${ranks[lvl][1]}.png`; mood.classList.add('bump'); setTimeout(() => mood.classList.remove('bump'), 300); lastLvl = lvl; }
  // mini preview: 3 min delay, ~20 min smooth ramp (shorter on short streams), gentle drift, staggered exit
  const mins = Hh * 60, ramp = Math.min(20, mins * .3), ss = k => k <= 0 ? 0 : k >= 1 ? 1 : k*k*k*(k*(k*6 - 15) + 10);
  const pts = []; for (let i = 0; i <= 60; i++) { const t = i / 60 * mins;
    let y = ss((t - 3) / ramp) * (1 + .03 * Math.sin(t / 7)) * (1 - ss((t - (mins - 5)) / 5)); pts.push([i * 5, 64 - y * 54]); }
  const d = 'M' + pts.map(q => q[0] + ' ' + q[1].toFixed(1)).join(' L');
  document.getElementById('miniL').setAttribute('d', d); document.getElementById('miniA').setAttribute('d', d + ' L300 70 L0 70Z');
  document.getElementById('miniPeak').textContent = `~${fmt(V)} peak`;
  document.getElementById('miniMid').textContent = `${Hh / 2} h`; document.getElementById('miniEnd').textContent = `${Hh} h`;
  // nudge toward a plan when it's cheaper for regular streamers
  const match=catalogue.find(p=>p.viewers>=V); const plan=match?[match.name,match.price]:null;
  tip.hidden = !(plan && total > plan[1] * .6);
  if (plan) tip.innerHTML = `💡 Streaming often? <b>${plan[0]}</b> covers every stream for <b>$${plan[1]}/mo</b>. <a href="#pricing">See plans →</a>`;
}
cv.addEventListener('input', () => { V = VSTEPS[+cv.value]; calc(); });
chh.addEventListener('input', () => { Hh = +chh.value; calc(); });
cvn.addEventListener('change', () => { V = clamp(Math.round((+cvn.value || 10) / 5) * 5, 10, 1000); calc(); });
chn.addEventListener('change', () => { Hh = clamp(Math.round(+chn.value || 1), 1, 24); calc(); });
document.getElementById('pv').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { V = +b.dataset.v; calc(); } });
document.getElementById('ph').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { Hh = +b.dataset.h; calc(); } });
packs.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { e.preventDefault(); F = +b.dataset.f; calc(); } });
[ac, af].forEach(el => el.addEventListener('change', calc));
calc();
// duel scenes: ghost uptime ticks, siege viewers climb
const ghUp = document.getElementById('ghUp'), sgW = document.getElementById('sgW');
let gs = 3*3600 + 58*60 + 12, sw = 1312;
if (!reduce) setInterval(() => {
  gs++; ghUp.textContent = `${gs/3600|0}:${String(gs/60%60|0).padStart(2,'0')}:${String(gs%60).padStart(2,'0')}`;
  sw += Math.round(Math.random()*5 - 1); sgW.textContent = fmt(sw);
}, 1000);

// join engine chart: start delay -> smootherstep ramp -> slow drift -> gentle staggered exit
const smoother = k => k <= 0 ? 0 : k >= 1 ? 1 : k*k*k*(k*(k*6 - 15) + 10);
const KZ_END = 54, KZ_TARGET = 150;
function kzValue(t, delay, ramp){
  const plateau = t2 => { const e = smoother((t2 - delay) / ramp);
    const drift = .035*Math.sin(.42*t2 + .6) + .018*Math.sin(1.05*t2 + 2) + .007*Math.sin(2.6*t2);
    return KZ_TARGET * e * (1 + drift * e); };          // drift grows with the crowd, so the ramp stays smooth
  if (t < delay) return 0;
  if (t < KZ_END) return plateau(t);
  return plateau(KZ_END) * (1 - smoother((t - KZ_END) / 5));
}
console.assert(kzValue(2, 3, 20) === 0, 'no viewers during delay');
console.assert(kzValue(30, 0, 10) > 135 && kzValue(60, 3, 20) < 1, 'plateau near target, empty after end');
console.assert(kzValue(4, 3, 20) < 2, 'ramp starts gently');
const X = t => 30 + t * 9.5, Y = v => 220 - v * 1.2;
function smoothPath(pts){                                // Catmull-Rom -> cubic Bezier
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}
const $k = id => document.getElementById(id);
const kzLive = $k('kzLive'), kzArea = $k('kzArea'), kzGhost = $k('kzGhost'), kzDot = $k('kzDot'), kzRing = $k('kzRing'), kzCur = $k('kzCur'),
      kzClipR = $k('kzClipR'), kzMarks = $k('kzMarks'), kzFx = $k('kzFx'), kzMin = $k('kzMin'), kzVal = $k('kzVal');
$k('kzCheap').setAttribute('d', `M${X(0)} 220 L${X(.3)} ${Y(150)} L${X(KZ_END)} ${Y(150)} L${X(KZ_END + .3)} 220 L600 220`);
let kzD = 3, kzR = 20, kzStart = performance.now(), kzLast = 0, kzFxAt = 0;
const KZ_LOOP = 26000, KZ_HOLD = 2200;                    // 60 stream minutes in 26 s, then hold
function kzMarkers(){
  const m = [[0, 'go live'], [kzD, '1st viewer'], [kzD + kzR, 'full crowd'], [KZ_END, 'stream end']];
  const lift = [-30, -12, -10, -10];                      // stack the two labels that start on the baseline
  kzMarks.innerHTML = m.filter(([t], i) => !(i === 1 && kzD === 0)).map(([t, l], j, arr) => { const i = m.findIndex(q => q[1] === l), x = X(t), y = Y(kzValue(t, kzD, kzR));
    return `<g class="kzmk" data-t="${t}"><line x1="${x}" x2="${x}" y1="${y + lift[i]}" y2="220" stroke="rgba(255,255,255,.12)"/><circle class="c" cx="${x}" cy="${y}" r="4" fill="#0b0e0c" stroke="${i === 3 ? '#ff8a8f' : '#53fc18'}" stroke-width="2"/><text x="${x + (i === 3 ? -6 : 6)}" y="${y + lift[i]}" text-anchor="${i === 3 ? 'end' : 'start'}">${l}</text></g>`; }).join('');
}
function kzDraw(){
  const pts = []; for (let t = 0; t <= 60; t += .25) pts.push([X(t), Y(kzValue(t, kzD, kzR))]);
  const d = smoothPath(pts);
  kzLive.setAttribute('d', d); kzGhost.setAttribute('d', d); kzArea.setAttribute('d', d + ` L600 220 L${X(0)} 220Z`);
  $k('kzDelay').setAttribute('x', X(0)); $k('kzDelay').setAttribute('width', X(kzD) - X(0));
  $k('kzDelayT').setAttribute('x', X(0) + 4); $k('kzDelayT').style.display = kzD ? '' : 'none';
  kzMarkers(); kzStart = performance.now(); kzLast = 0;
}
function kzSpawn(x, y, up){
  const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  t.setAttribute('x', x + 8); t.setAttribute('y', y - 6); t.setAttribute('class', 'kzp' + (up ? '' : ' dn')); t.textContent = up ? '+1' : '-1';
  kzFx.append(t); setTimeout(() => t.remove(), 1300);
}
function kzFrame(now){
  const el = (now - kzStart) % (KZ_LOOP + KZ_HOLD), t = Math.min(60, el / KZ_LOOP * 60), v = kzValue(t, kzD, kzR), x = X(t), y = Y(v);
  kzClipR.setAttribute('width', x);
  [kzDot, kzRing].forEach(c => { c.setAttribute('cx', x); c.setAttribute('cy', y); });
  kzCur.setAttribute('x1', x); kzCur.setAttribute('x2', x);
  kzMarks.querySelectorAll('.kzmk').forEach(g => g.classList.toggle('on', t >= +g.dataset.t));
  kzMin.textContent = Math.floor(t); kzVal.textContent = Math.round(v);
  const dv = Math.round(v) - Math.round(kzLast);
  if (dv !== 0 && now - kzFxAt > 260 && t < 60) { kzSpawn(x, y, dv > 0); kzFxAt = now; }
  kzLast = el < 50 ? 0 : v;
  if (!reduce) requestAnimationFrame(kzFrame);
}
document.querySelectorAll('.seg').forEach(g => g.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  g.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
  if (b.dataset.d) kzD = +b.dataset.d; if (b.dataset.r) kzR = +b.dataset.r; kzDraw();
}));
kzDraw();
if (reduce) { kzStart = performance.now() - KZ_LOOP * .6; kzFrame(performance.now()); } else requestAnimationFrame(kzFrame);

// join log: unique residential IPs, joins and occasional leaves
const kzLog = document.getElementById('kzLog');
const geo = [['🇺🇸','Comcast'],['🇩🇪','Telekom'],['🇧🇷','Claro'],['🇬🇧','BT'],['🇵🇱','Orange'],['🇨🇦','Rogers'],['🇪🇸','Movistar'],['🇫🇷','Free'],['🇲🇽','Telmex'],['🇳🇱','Ziggo']];
const dev = ['Chrome · Windows','Safari · iPhone','Chrome · Android','Edge · Windows','Firefox · macOS','Kick app · iPad'];
const r = n => Math.floor(Math.random() * n), seen = new Set();
function kzRow(){
  let ip; do { ip = `${20 + r(200)}.${r(255)}`; } while (seen.has(ip)); seen.add(ip);  // never repeat an address
  const [f, isp] = geo[r(geo.length)], out = Math.random() < .18, el = document.createElement('div');
  el.className = out ? 'out' : 'in';
  const nm = `viewer_${(0x1000 + r(0xefff)).toString(16).toUpperCase()}`;
  el.innerHTML = `${avatar(nm)}<span class="who" style="color:hsl(${hashN(nm) % 360} 75% 68%)">${nm} <i>${out ? 'left the stream' : 'joined'}</i></span><span class="ip">${f} ${ip}.•••.••</span><small>${isp} · residential · ${dev[r(dev.length)]}</small>`;
  kzLog.append(el); if (kzLog.children.length > 9) kzLog.firstElementChild.remove();
}
setTimeout(() => { for (let i = 0; i < 6; i++) kzRow(); if (!reduce) setInterval(kzRow, 1100); });  // after avatar() consts are defined
// chat bot demo: AI mode reacts to stream events, manual mode posts your lines
const cbSrc = document.getElementById('cbSrc'), cbStrip = document.getElementById('cbStrip'), cbFeed = document.getElementById('cbFeed'),
      cbStatus = document.getElementById('cbStatus'), cbPace = document.getElementById('cbPace');
// [name, color, badges]
const cbUsers = [['pixel_oni','#ff6bd6',''],['mothra_main','#ffd166',VIP],['olek_irl','#7aa2ff',sub(15,'#ffd166')],['grubgonzola','#c792ff',OG],
  ['oliwcia','#ff7ab6',sub(31,'#7dd3fc')],['lurkzz','#9ad0ff',''],['kama5226','#4fd1c5',sub(43,'#53fc18')],['slotbaron','#ffb21e',sub(2,'#ffd166')],['newguy_77','#ff8a5b','']];
const events = [
  ['Walked past the giant kaiju billboard', ['THAT BILLBOARD ZillaShock','turn around, film it again','ok that eye is following us KEKZ']],
  ['Viewer asked: where are you right now?', ['@newguy_77 hes in the shopping street, day 41 of the trip','check !location for the map']],
  ['Rain is getting heavier', ['umbrella speedrun ZillaCry','rain stream is the best stream ZillaLove']],
  ['Stopped at a ramen stand', ['get the spicy one ZillaHype','im so hungry now ZillaRage','rate it out of 10']],
];
const myLines = ['lets gooo ZillaHype','first time here, love the vibe','KEKZ KEKZ','where are we going next?','ZillaLove ZillaLove'];
let cbMode = 'ai', cbE = 0, cbTimer;
const rnd = a => a[Math.floor(Math.random() * a.length)];
function cbMsg(text, tag){
  const [n, c, bd] = rnd(cbUsers.filter(u => !text.includes(u[0]))), el = document.createElement('div');
  el.className = 'kk-m'; el.innerHTML = `${bd}<span class="u" style="color:${c}">${n}</span>: ${emo(text)}${tag}`;
  cbFeed.append(el); while (cbFeed.children.length > 14) cbFeed.firstElementChild.remove();
}
function cbAI(){
  const [ev, replies] = events[cbE++ % events.length];
  cbSrc.innerHTML = `<span class="event"><b>ON STREAM</b>${ev}</span>`;
  cbStatus.innerHTML = '<span class="typing"><i></i><i></i><i></i></span> AI is typing';
  replies.forEach((r, i) => setTimeout(() => cbMode === 'ai' && cbMsg(r, '<span class="aim">✦ AI</span>'), 700 + i * 950));
}
function cbManual(){
  const i = Math.floor(Math.random() * myLines.length);
  cbStrip.querySelectorAll('.ln').forEach((d, k) => d.classList.toggle('on', k === i));
  cbMsg(myLines[i], '<span class="aim me">✎ your line</span>');
  cbStatus.textContent = `next line in 0:${String(40 + Math.floor(Math.random() * 50)).padStart(2,'0')}`;
}
function cbStart(mode){
  cbMode = mode; clearInterval(cbTimer); cbFeed.innerHTML = '';
  if (mode === 'ai') {
    cbPace.textContent = '6 msg / min';
    cbStrip.innerHTML = '<span class="hint">✦ AI reads the stream and chat, then writes</span>';
    cbAI(); if (!reduce) cbTimer = setInterval(cbAI, 4200);
  } else {
    cbPace.textContent = 'gap 40 to 90 s';
    cbSrc.innerHTML = '<span class="event"><b>YOUR LIST</b>5 lines · random order · random sender</span>';
    cbStrip.innerHTML = myLines.map(l => `<span class="ln">${emo(l)}</span>`).join('');
    cbManual(); if (!reduce) cbTimer = setInterval(cbManual, 2200);
  }
}
const mtabs = [...document.querySelectorAll('.modes [role=tab]')];
function mrnd(t){
  mtabs.forEach(x => { const on = x === t; x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1;
    document.getElementById(x.getAttribute('aria-controls')).hidden = !on; });
  t.parentElement.dataset.m = t.id === 'mt1' ? 'ai' : 'manual';
  cbStart(t.id === 'mt1' ? 'ai' : 'manual');
}
mtabs.forEach((t, i) => { t.addEventListener('click', () => mrnd(t));
  t.addEventListener('keydown', e => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const n = mtabs[1 - i]; mrnd(n); n.focus(); } }); });
cbStart('ai');

// follow bot demo: dots land across the day, counter and feed update
const fbDay = document.getElementById('fbDay'), fbNow = document.getElementById('fbNow'), fbCount = document.getElementById('fbCount'),
      fbToday = document.getElementById('fbToday'), fbFeed = document.getElementById('fbFeed'), fbClock = document.getElementById('fbClock');
const CAP = 80, HOUR_MS = 1500;   // one simulated hour = 1.5 s
// follow rate by hour: quiet night, steady day, bump before going live, peak while live (16:00 to 19:00)
const rate = h => h < 2 ? .5 : h < 7 ? .15 : h < 12 ? .7 : h < 15 ? 1 : h < 16 ? 1.6 : h < 19 ? 4 : 1.2;
function daySchedule(n){            // rejection sampling from rate(h), sorted
  const out = [];
  while (out.length < n) { const h = Math.random() * 24; if (Math.random() * 4 < rate(h)) out.push(h); }
  return out.sort((x, y) => x - y);
}
const pre = ['tokyo','ramen','neo','atomic','pixel','luna','gta','slot','night','kaiju','mochi','drift','oni','zen','rain'], post = ['_kev','_main','fan','_irl','_dan','_amy','_tv','99','_x','777','_ow','rex'];
let used = new Set();
function uniqueName(){ let n; do { n = pre[Math.random()*pre.length|0] + post[Math.random()*post.length|0] + (Math.random() < .4 ? (Math.random()*90+10|0) : ''); } while (used.has(n)); used.add(n); return n; }
const hue = n => { let x = 0; for (const c of n) x = (x * 31 + c.charCodeAt(0)) % 360; return `hsl(${x} 70% 62%)`; };
const hhmm = h => `${String(Math.floor(h)).padStart(2,'0')}:${String(Math.floor(h % 1 * 60)).padStart(2,'0')}`;
let sched, si, fbT, fbN = 1204, fbH, stack;
function fbDot(h, fresh){       // stack dots in hourly columns, 2 per row, bottom-up
  const hr = Math.floor(h), k = stack[hr]++, col = k % 2, row = k / 2 | 0;
  const d = document.createElement('span'); d.className = 'dot' + (fresh ? '' : ' old');
  d.style.left = `calc(${(hr + (col + .5) / 2) / 24 * 100}% - 3px)`; d.style.bottom = (8 + row * 8) + 'px';
  if (row < 7) fbDay.append(d);   // tall hours are counted but capped visually
}
// avatars: kaiju emote pics, unique identicons from the name, or the default silhouette
const AV_EMO = ['tri','stego','ptero','rex','anky','bronto','raptor','para'];
const hashN = n => { let x = 2166136261; for (const c of n) { x ^= c.charCodeAt(0); x = Math.imul(x, 16777619) >>> 0; } return x; };
function avatar(n){
  const h = hashN(n), kind = (h >>> 20) % 10;
  if (kind < 3) return `<span class="ava2"><img src="assets/avatars/${AV_EMO[h % AV_EMO.length]}.png" alt=""></span>`;
  if (kind < 8) {                                         // 5x5 mirrored identicon, unique per name
    const hue = h % 360; let cells = '';
    for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) if ((h >> (y * 3 + x)) & 1)
      [x, 4 - x].forEach(cx => cells += `<rect x="${cx * 4 + 2}" y="${y * 4 + 2}" width="4" height="4"/>`);
    return `<span class="ava2"><svg viewBox="0 0 24 24"><rect width="24" height="24" fill="hsl(${hue} 30% 14%)"/><g fill="hsl(${hue} 75% 62%)">${cells}</g></svg></span>`;
  }
  return '<span class="ava2"><svg viewBox="0 0 24 24"><rect width="24" height="24" fill="#2a3130"/><circle cx="12" cy="9.5" r="4" fill="#7c867f"/><path d="M4 22c.8-4.2 4-6.5 8-6.5s7.2 2.3 8 6.5z" fill="#7c867f"/></svg></span>';
}
function fbRow(h, fresh){
  const n = uniqueName(), hue = hashN(n) % 360, el = document.createElement('div');
  const badge = (hashN(n) >>> 12) % 6 === 0 ? `<span class="bd og">OG</span>` : '';
  el.className = 'fr' + (fresh ? ' fresh' : '');
  el.innerHTML = `${avatar(n)}<span class="txt">${badge}<span class="u" style="color:hsl(${hue} 80% 68%)">${n}</span> <span class="ev">followed!</span><span class="meta">${hhmm(h)} · nightowl_tv</span></span><em>+1</em>`;
  fbFeed.append(el); while (fbFeed.children.length > 7) fbFeed.firstElementChild.remove();
}
function newDay(startH){
  sched = daySchedule(CAP); si = 0; fbT = 0; stack = Array(24).fill(0); used = new Set();
  fbDay.querySelectorAll('.dot').forEach(d => d.remove()); fbFeed.innerHTML = ''; fbH = startH;
  while (si < sched.length && sched[si] < startH) { fbDot(sched[si], false); if (sched.length - si <= 0) break; si++; fbT++; }
  sched.slice(Math.max(0, si - 5), si).forEach(h => fbRow(h, false));
  fbToday.textContent = fbT;
}
function fbTick(dh){
  fbH += dh;
  if (fbH >= 24) { newDay(10); return fbTick(0); }  // skip the night so the chart never sits empty
  while (si < sched.length && sched[si] <= fbH && fbT < CAP) {
    fbDot(sched[si], true); fbRow(sched[si], true); fbCount.textContent = fmt(++fbN); fbToday.textContent = ++fbT; si++;
  }
  fbNow.style.left = (fbH / 24 * 100) + '%'; fbClock.textContent = hhmm(fbH);
  fbClock.style.transform = fbH > 20 ? 'translateX(calc(-100% - 6px))' : '';
}
console.assert(daySchedule(80).length === 80 && daySchedule(80).every((h, i, a) => !i || a[i-1] <= h), 'schedule sorted, full cap');
newDay(10); fbTick(0);
if (!reduce) { let last = performance.now(); setInterval(() => { const t = performance.now(); fbTick((t - last) / HOUR_MS); last = t; }, 200); }
// join feature cards: small looping demos, only animated while on screen
(function(){
  const root = document.getElementById('jfeats'); let on = false;
  new IntersectionObserver(e => { on = e[0].isIntersecting; }, {threshold: .1}).observe(root);
  // start delay: 3 min countdown, then viewers pop in
  const sdClock = document.getElementById('sdClock'), sdBar = document.getElementById('sdBar'), sdImgs = [...document.querySelectorAll('#sdCrowd img')];
  // ramp
  const rpPath = document.getElementById('rpPath'), rpDot = document.getElementById('rpDot'), rpClip = document.getElementById('rpClip'), rpNum = document.getElementById('rpNum'), rpStack = document.getElementById('rpStack');
  rpStack.innerHTML = ['rex','tri','stego','ptero','anky','raptor'].map(a => `<span><img src="assets/avatars/${a}.png" alt=""></span>`).join('');
  const rpAv = [...rpStack.children], rpLen = rpPath.getTotalLength();
  // fluctuation
  const fxL = document.getElementById('fxL'), fxA = document.getElementById('fxA'), fxDot = document.getElementById('fxDot'), fxNum = document.getElementById('fxNum'), fxChg = document.getElementById('fxChg');
  const buf = [148]; for (let i = 1; i < 41; i++) buf.push(Math.max(138, Math.min(158, buf[i-1] + (Math.random() - .5) * 4 + (148 - buf[i-1]) * .08)));
  // radar
  const radar = document.getElementById('radar'), ipCard = document.getElementById('ipCard');
  const geo = [['🇺🇸','Comcast'],['🇩🇪','Telekom'],['🇧🇷','Claro'],['🇬🇧','BT'],['🇵🇱','Orange'],['🇨🇦','Rogers'],['🇪🇸','Movistar'],['🇯🇵','NTT']], seenIp = new Set();
  function ping(){
    const a = Math.random() * Math.PI * 2, r = 12 + Math.random() * 32, i = document.createElement('i');
    i.style.left = (48 + Math.cos(a) * r) + 'px'; i.style.top = (48 + Math.sin(a) * r) + 'px'; radar.append(i); setTimeout(() => i.remove(), 2500);
    let ip; do { ip = `${20 + Math.random()*200|0}.${Math.random()*255|0}`; } while (seenIp.has(ip)); seenIp.add(ip);
    const [f, isp] = geo[Math.random()*geo.length|0], row = document.createElement('div'); row.className = 'row';
    row.innerHTML = `${f} <b>${ip}</b>.•••<em>✓ new</em>`; row.title = isp;
    ipCard.prepend(row); while (ipCard.children.length > 3) ipCard.lastElementChild.remove();
  }
  for (let k = 0; k < 3; k++) ping();
  const t0 = performance.now(); let lastPing = 0, lastFx = 0;
  function frame(now){
    requestAnimationFrame(frame); if (!on) return;
    const t = (now - t0) / 1000;
    // start delay: 0-3 s countdown (stands for 3 min), 3-5.5 s crowd, loop 6.5 s
    const sdT = t % 6.5, k = Math.min(1, sdT / 3), secs = Math.floor(k * 180);
    sdClock.firstChild.textContent = `${secs/60|0}:${String(secs%60).padStart(2,'0')}`;
    sdClock.lastChild.textContent = k < 1 ? 'waiting before first viewer' : 'viewers arriving';
    sdBar.style.width = (k * 100) + '%'; sdBar.classList.toggle('done', k >= 1);
    sdImgs.forEach((im, i) => im.classList.toggle('in', sdT > 3.2 + i * .35));
    // ramp: draw over 4 s, hold 1.5 s
    const rk = Math.min(1, (t % 5.5) / 4), e = rk*rk*(3 - 2*rk), pt = rpPath.getPointAtLength(e * rpLen);
    rpClip.setAttribute('width', pt.x); rpDot.setAttribute('cx', pt.x); rpDot.setAttribute('cy', pt.y);
    rpNum.textContent = Math.round((106 - pt.y) / 70 * 150);
    rpAv.forEach((s, i) => s.classList.toggle('in', e > (i + 1) / (rpAv.length + 1)));
    // fluctuation: new sample every 250 ms, line scrolls left smoothly between samples
    if (now - lastFx > 250) { lastFx = now; const prev = buf[buf.length - 1];
      const next = Math.max(138, Math.min(158, prev + (Math.random() - .5) * 4 + (148 - prev) * .08)); buf.shift(); buf.push(next);
      fxNum.textContent = Math.round(next); const pct = ((next - 148) / 148 * 100);
      fxChg.textContent = (pct >= 0 ? '+' : '') + pct.toFixed(1) + '%'; fxChg.classList.toggle('dn', pct < 0); }
    const off = (now - lastFx) / 250 * 5, Yf = v => 40 - (v - 148) * 3.2;
    const d = buf.map((v, i) => `${i ? 'L' : 'M'}${(i * 5 - off).toFixed(1)} ${Yf(v).toFixed(1)}`).join(' ');
    fxL.setAttribute('d', d); fxA.setAttribute('d', d + ` L${200 - off} 80 L${-off} 80Z`);
    fxDot.setAttribute('cx', 200 - off); fxDot.setAttribute('cy', Yf(buf[buf.length - 1]));
    // radar ping every 1.1 s
    if (now - lastPing > 1100) { lastPing = now; ping(); }
  }
  if (!reduce) requestAnimationFrame(frame);
  else { on = true; sdBar.style.width = '100%'; sdBar.classList.add('done'); sdImgs.forEach(i => i.classList.add('in')); rpAv.forEach(s => s.classList.add('in')); rpClip.setAttribute('width', 200); rpNum.textContent = 150; }
})();
// how it works: typing channel name, modules switching, live counter with chart
(function(){
  const type = document.getElementById('stType'), ok = document.getElementById('stOk'), nm = document.getElementById('stName'),
        sws = [...document.querySelectorAll('#stSw .tg')], onCnt = document.getElementById('stOnCnt'), crowd = document.getElementById('stCrowd'), track = document.getElementById('stTrack'),
        cnt = document.getElementById('stCnt'), L = document.getElementById('stL'), A = document.getElementById('stA');
  const draw = k => { const pts = []; for (let i = 0; i <= 40; i++) { const x = i / 40, e = Math.min(1, x / Math.max(k, .01)); const s = e*e*(3 - 2*e) * Math.min(1, k * 1.2);
      pts.push(`${i ? 'L' : 'M'}${(x * 200).toFixed(1)} ${(42 - s * 36 * (1 + .04 * Math.sin(i * .9))).toFixed(1)}`); }
    const d = pts.join(' '); L.setAttribute('d', d); A.setAttribute('d', d + ' L200 44 L0 44Z'); };
  if (reduce) { type.textContent = 'nightowl_tv'; ok.classList.add('on'); cnt.textContent = '1,312'; draw(1); return; }
  const names = ['nightowl_tv','ramen_kaiju','mothra_main']; let ni = 0;
  (function typeName(){
    const n = names[ni++ % names.length]; let i = 0; ok.classList.remove('on'); type.textContent = ''; nm.textContent = n;
    const t = setInterval(() => { type.textContent = n.slice(0, ++i);
      if (i >= n.length) { clearInterval(t); setTimeout(() => ok.classList.add('on'), 250); setTimeout(typeName, 2600); } }, 105);
  })();
  const sizes = [150, 300, 80, 500]; let k = 0;
  setInterval(() => { const tg = sws[k % sws.length]; tg.classList.toggle('off'); k++;
    onCnt.textContent = sws.filter(x => !x.classList.contains('off')).length + ' active';
    const v = sizes[k % sizes.length]; crowd.textContent = v; track.style.width = (v / 600 * 100) + '%'; }, 1500);
  let t0 = performance.now();
  (function f(now){ const ph = ((now - t0) % 7000) / 5000, kk = Math.min(1, ph);
    cnt.textContent = fmt(Math.round(1312 * kk * kk * (3 - 2 * kk))); draw(kk); requestAnimationFrame(f); })(t0);
})();

// arsenal widgets: live viewer count + follow alerts
(() => {
  const vc = document.getElementById('kvc'), kf = document.getElementById('kfol');
  if (!vc || !kf || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let n = 1312;
  setInterval(() => { n = Math.max(1290, Math.min(1340, n + Math.round((Math.random() - .45) * 6))); vc.textContent = n.toLocaleString('en-US'); }, 1400);
  const who = [['tri','#7aa8ff','horn_hunter'],['stego','#ff9a4a','mochi_fan'],['ptero','#b48cff','skylurk'],['rex','#ff7ab6','rex_plays'],['anky','#ffd166','tank_mode'],['bronto','#4fd1c5','longneck_tv'],['raptor','#ff5b5b','clutch_raptor'],['para','#e6e0d4','cozy_lurk']];
  let i = 0;
  setInterval(() => {
    if (document.getElementById('p3').hidden) return;
    const [a, c, u] = who[i++ % who.length], r = document.createElement('div');
    r.className = 'kf-r';
    r.innerHTML = `<img src="assets/avatars/${a}.png" alt=""><span><b style="color:${c}">${u}</b> followed<small>just now</small></span><em>+1</em>`;
    kf.querySelectorAll('small').forEach((s, k) => s.textContent = ['2 min ago','6 min ago','13 min ago'][k] || '');
    kf.prepend(r); while (kf.children.length > 3) kf.lastElementChild.remove();
  }, 2600);
})();

// hero backdrop: rain + rising embers on a canvas, mouse parallax
(() => {
  const cv = document.getElementById('heroFx'), bg = cv && cv.parentElement;
  if (!cv || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const g = cv.getContext('2d'); let W = 0, H = 0, on = true, rain = [], emb = [];
  const size = () => { const d = Math.min(devicePixelRatio || 1, 1.5); W = bg.clientWidth; H = bg.clientHeight; cv.width = W * d; cv.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); };
  const drop = () => ({x: Math.random() * W * 1.2, y: Math.random() * -H, v: 9 + Math.random() * 7, l: 10 + Math.random() * 16, a: .08 + Math.random() * .16});
  const ember = (y) => ({x: W * (.05 + Math.random() * .93), y: y ?? H * (.6 + Math.random() * .32), v: .18 + Math.random() * .4, r: 1.1 + Math.random() * 2.2, p: Math.random() * 6.3, life: 1 + Math.random() * .6});
  size(); rain = Array.from({length: Math.round(W / 9)}, () => { const d = drop(); d.y = Math.random() * H; return d; });
  emb = Array.from({length: 30}, () => ember(H * Math.random()));
  addEventListener('resize', size);
  new IntersectionObserver(e => { on = e[0].isIntersecting; if (on) requestAnimationFrame(tick); }).observe(bg);
  addEventListener('pointermove', e => { bg.style.setProperty('--px', (e.clientX / innerWidth - .5) * -18 + 'px'); bg.style.setProperty('--py', (e.clientY / innerHeight - .5) * -10 + 'px'); }, {passive: true});
  function tick(){
    if (!on) return;
    g.clearRect(0, 0, W, H);
    g.lineWidth = 1;
    for (const d of rain) {
      g.strokeStyle = `rgba(200,235,210,${d.a})`; g.beginPath(); g.moveTo(d.x, d.y); g.lineTo(d.x - d.l * .18, d.y + d.l); g.stroke();
      d.y += d.v; d.x -= d.v * .18; if (d.y > H) Object.assign(d, drop(), {y: -20});
    }
    for (const m of emb) {
      m.y -= m.v; m.p += .03; m.x += Math.sin(m.p) * .35; m.life -= .0009;
      const a = Math.max(0, Math.min(1, m.life)) * (.5 + .5 * Math.sin(m.p * 2));
      g.fillStyle = `rgba(83,252,24,${a * .18})`; g.beginPath(); g.arc(m.x, m.y, m.r * 3.5, 0, 6.29); g.fill();  // soft halo, cheaper than shadowBlur
      g.fillStyle = `rgba(170,255,120,${a})`; g.beginPath(); g.arc(m.x, m.y, m.r, 0, 6.29); g.fill();
      if (m.life <= 0 || m.y < H * .04) Object.assign(m, ember());
    }
    requestAnimationFrame(tick);
  }
})();
