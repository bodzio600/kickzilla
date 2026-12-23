import { WorkerMap } from "./WorkerMap";
import "./viewer-settings.css";
import { SlidersHorizontal, History, ChevronDown, Play, Pause } from "lucide-react";
import { ChannelPreview } from "./ChannelPreview";
import { FormEvent, useEffect, useId, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  Check,
  Eye,
  MessageSquare,
  UserPlus,
} from "lucide-react";
import { api, Plan, Sample, Subscription } from "./api";
export const money = (n: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(n);
export function Brand() {
  return (
    <Link className="brand" to="/" aria-label="kickZILLA home">
      <span className="brand-mark">
        Z<span>▲▲▲</span>
      </span>
      <span>
        kick<b>ZILLA</b>
      </span>
    </Link>
  );
}
export function Notice({
  error,
  children,
}: {
  error?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={"notice " + (error ? "error" : "")}
      role={error ? "alert" : "status"}
    >
      {children}
    </div>
  );
}
export function Unavailable() {
  return (
    <div className="module-grid">
      <div className="module-off">
        <MessageSquare size={20} />
        <div>
          <b>Roar Chat</b>
          <span>Chat bot is currently unavailable.</span>
        </div>
        <span className="badge neutral">Unavailable</span>
      </div>
      <div className="module-off">
        <UserPlus size={20} />
        <div>
          <b>Swarm Follows</b>
          <span>Follow bot is currently unavailable.</span>
        </div>
        <span className="badge neutral">Unavailable</span>
      </div>
    </div>
  );
}
export function PlanCards({
  plans,
  onChoose,
}: {
  plans: Plan[];
  onChoose: (id: string) => void;
}) {
  return (
    <div className="kz-pricing">
      {plans.map((p) => (
        <article
          key={p.id}
          className={"price-card " + (p.id === "mega" ? "featured" : "")}
        >
          {p.id === "mega" && <div className="popular">THE CROWD FAVORITE</div>}
          <div className="plan-emoji">{p.icon}</div>
          <h3>{p.name}</h3>
          <p>{p.description}</p>
          <div className="price">
            {money(p.price)}
            <span>/ 30 days · ${p.weekly} per week</span>
          </div>
          <div className="price-allocation">
            <span>
              <Eye size={16} /> Viewer connections
            </span>
            <strong>{p.viewers}</strong>
          </div>
          <ul>
            <li>
              <Check size={15} /> Live target controls
            </li>
            <li>
              <Check size={15} /> Start delay & gradual ramp
            </li>
            <li>
              <Check size={15} /> Auto-detect stream status
            </li>
            <li>
              <Check size={15} /> Connection history & logs
            </li>
          </ul>
          <button
            className={p.id === "mega" ? "button primary" : "button secondary"}
            onClick={() => onChoose(p.id)}
          >
            Choose {p.name}
            <ArrowUpRight size={16} />
          </button>
          <small>Chat & follow bots unavailable</small>
        </article>
      ))}
    </div>
  );
}
export const statusLabel = (s: string) =>
  ({
    paused: "Paused",
    running: "Connected",
    ramping: "Connections joining",
    starting: "Starting",
    waiting_for_live: "Waiting for live",
    lookup_error: "Channel lookup error",
    connection_error: "Connection error",
    worker_offline: "Worker offline",
    expired: "Expired",
    capacity_limit: "Capacity reached",
  })[s] || s;
export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={
        "badge " +
        (status === "running"
          ? "green"
          : [
                "lookup_error",
                "connection_error",
                "worker_offline",
                "capacity_limit",
              ].includes(status)
            ? "amber"
            : "neutral")
      }
    >
      <i />
      {statusLabel(status)}
    </span>
  );
}
// Leave intervals with missing readings open and space samples by their timestamps.
function chartPath(values: (number | null)[], times: number[], max: number) {
  const start = times[0];
  const duration = times[times.length - 1] - start;
  let path = "";
  let previous: number | undefined;
  values.forEach((value, i) => {
    if (value == null) {
      previous = undefined;
      return;
    }
    const x = duration ? ((times[i] - start) / duration) * 1000 : 500;
    const y = 100 - (value / max) * 100;
    const point = `${x.toFixed(2)} ${y.toFixed(2)}`;
    // The worker writes a sample every 15 seconds. Leave longer outages visible.
    if (previous === undefined || times[i] - previous > 45_000) {
      path += `M ${point} h 0.001 M ${point} `;
    } else {
      path += `L ${point} `;
    }
    previous = times[i];
  });
  return path;
}

const series = [
  { key: "active_viewers", name: "Connected sessions", color: "#78fa44" },
  { key: "observed_viewers", name: "Kick viewers", color: "#79baff" },
] as const;

// Ramp shape only; how long arrival takes is the subscription's Connection ramp.
const arrivalStyles = [
  ["0,0", "Gentle: slow start, slow finish"],
  ["50,50", "Steady: even pace"],
  ["100,0", "Fast start: most viewers early"],
  ["100,100", "Fast: quick bursts at start and end"],
] as const;

const periods = [[15,"15m"],[60,"1h"],[360,"6h"],[720,"12h"],[1440,"24h"],[2880,"48h"],[4320,"72h"]] as const;
const dayLabel = new Intl.DateTimeFormat(undefined,{day:"numeric",month:"short"});
const timeLabel = new Intl.DateTimeFormat(undefined,{hour:"2-digit",minute:"2-digit",hourCycle:"h23"});

export function ViewerChart({sub,online}:{sub:Subscription;online:boolean}) {
  const subscriptionId=sub.id;
  const id = useId();
  const [samples, setSamples] = useState<Sample[]>([]);
  const [error, setError] = useState(false);
  const [minutes, setMinutes] = useState(4320);
  const [day, setDay] = useState("");
  const [metric, setMetric] = useState("both");
  const [cursor, setCursor] = useState<number | null>(null);

  useEffect(() => {
    let stopped = false;
    let timer: number;
    let cached: Sample[] = [];
    async function poll() {
      if (!document.hidden) {
        try {
          // Re-fetch the last timestamp because PostgreSQL has sub-millisecond precision.
          const since = cached.at(-1)?.created_at;
          const query = since ? "?since="+encodeURIComponent(since) : "";
          const latest = await api<Sample[]>("/subscriptions/"+subscriptionId+"/samples"+query);
          if (stopped) return;
          const cutoff = Date.now() - 72*3600000;
          const next = cached.filter(s => Date.parse(s.created_at)>=cutoff && s.created_at!==since).concat(latest);
          if (next.length!==cached.length || next.at(-1)?.created_at!==since) {
            cached = next;
            setSamples(next);
          }
          setError(false);
        } catch {
          if (!stopped) setError(true);
        }
      }
      if (!stopped) timer = window.setTimeout(poll, 15000);
    }
    void poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [subscriptionId]);

  const days = useMemo(() => {
    const dates = new Set<string>();
    for (const sample of samples) dates.add(dayLabel.format(Date.parse(sample.created_at)));
    return Array.from(dates).reverse();
  }, [samples]);
  const selectedDay = days.includes(day) ? day : "";
  const {rows,times,span,lines,max} = useMemo(() => {
    const end = Date.parse(samples.at(-1)?.created_at || "");
    const rows = samples.filter(s => selectedDay
      ? dayLabel.format(Date.parse(s.created_at))===selectedDay
      : Date.parse(s.created_at) >= end - minutes*60000);
    const times = rows.map(s => Date.parse(s.created_at));
    const span = times[times.length-1] - times[0];
    const visible = series.filter(l=>metric==="both" || l.key===metric).map(line => {
      const values = rows.map(s => s[line.key]);
      const valid = values.filter((v): v is number => v !== null);
      return {...line, values, peak:valid.length ? Math.max(...valid) : null,
        avg: valid.length ? Math.round(valid.reduce((a,b)=>a+b,0)/valid.length) : null};
    });
    const peak = Math.max(1,...visible.map(l=>l.peak ?? 0));
    const unit = 10 ** Math.floor(Math.log10(peak));
    const max = 4 * Math.ceil(Math.ceil(peak * 5 / unit) * unit / 20);
    const lines = visible.map(line=>{
      const d = chartPath(line.values,times,max);
      const area = d.split("M ").filter(Boolean).map(part=>"M "+part+"V 100 H "+part.split(" ")[0]+" Z").join(" ");
      return {...line,d,area};
    });
    return {rows,times,span,lines,max};
  }, [samples, selectedDay, minutes, metric]);
  const format = (t:number) => dayLabel.format(t)+" "+timeLabel.format(t);
  const index=Math.min(cursor??-1,times.length-1);
  const x = span ? 100*(times[index]-times[0])/span : 50;
  return <><section className="panel timeline">
    <header>
      <h2>Viewer activity</h2>
      <div role="group" aria-label="Period ending at last sample">
        {periods.map(([m,label])=><button key={m} aria-pressed={!selectedDay && minutes===m}
          onClick={()=>{setMinutes(m);setDay("");setCursor(null)}}>{label}</button>)}
      </div>
    </header>
    <div className="activity-filters">
      <select aria-label="Activity day" value={selectedDay} onChange={e=>{setDay(e.target.value);setCursor(null)}}>
        <option value="">All days</option>
        {days.map(d=><option key={d}>{d}</option>)}
      </select>
      <select aria-label="Activity metric" value={metric} onChange={e=>{setMetric(e.target.value);setCursor(null)}}>
        <option value="both">Both metrics</option>
        {series.map(l=><option key={l.key} value={l.key}>{l.name}</option>)}
      </select>
      {times.length>0 && <span>{format(times[0])} – {format(times.at(-1)!)}</span>}
    </div>
    {error && <span role="alert">Couldn’t refresh activity. Retrying…</span>}
    {!rows.length ? <p className="chart-no-readings">Activity will appear after the first reading.</p> : <>
      <div className="series-key">{lines.map(l=><div key={l.key}>
        <strong><i style={{background:l.color}}/>{l.name}</strong>
        {l.peak === null ? "No readings" : <span>Peak <b>{l.peak}</b> · Avg <b>{l.avg}</b></span>}
      </div>)}</div>
      <div className="trace" role="slider" aria-label="Inspect viewer readings"
        aria-valuemin={0} aria-valuemax={rows.length-1} aria-valuenow={index<0?rows.length-1:index}
        aria-valuetext={format(times.at(index)!)+" "+lines.map(l=>l.name+" "+(l.values.at(index)??"unavailable")).join(", ")}
        tabIndex={0} onBlur={()=>setCursor(null)} onPointerLeave={e=>{if(e.pointerType==="mouse") setCursor(null)}}
        onKeyDown={e=>{
          if(e.key==="Escape") setCursor(null);
          if(e.key==="ArrowLeft" || e.key==="ArrowRight"){
            e.preventDefault();
            setCursor(Math.max(0, Math.min(rows.length-1,(index<0?rows.length-1:index)+(e.key==="ArrowLeft"?-1:1))));
          }
        }}
        onPointerMove={inspect} onPointerDown={inspect}>
        {[0,1,2,3,4].map(n=><div key={n} className="guide" style={{top:n*25+"%"}}><span>{max*(4-n)/4}</span></div>)}
        <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
          {lines.map(({d,area,color,key})=>{
            return <g key={key}>
              <linearGradient id={id+key} x2="0" y2="1">
                <stop stopColor={color} stopOpacity=".25"/><stop offset="1" stopColor={color} stopOpacity=".01"/>
              </linearGradient>
              <path d={d} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke"/>
              <path d={area} fill={`url(#${id+key})`}/>
            </g>
          })}
        </svg>
        {index>=0 && <div className="hair" style={{left:x+"%"}}>
          <div className="readout" style={x>50?{right:5}:{left:5}}>
            {dayLabel.format(times[index])+" "+new Date(times[index]).toLocaleTimeString()}
            {lines.map(l=><div key={l.key} style={{color:l.color}}>{l.key==="active_viewers"?"Sessions":"Kick"} · {l.values[index]??"—"}</div>)}
          </div>
        </div>}
      </div>
      <div className="ticks">{(span>=240000?[0,.25,.5,.75,1]:span>=60000?[0,1]:[0]).map(f=><span key={f}>{dayLabel.format(times[0]+span*f)}<br/>{timeLabel.format(times[0]+span*f)}</span>)}</div>
    </>}
  </section>
  <WorkerMap sub={sub} online={online}/>
  </>;
  function inspect(e: React.PointerEvent<HTMLDivElement>) {
    const rect=e.currentTarget.getBoundingClientRect();
    const t=times[0]+span*(e.clientX-rect.left)/rect.width;
    setCursor(times.reduce((best,v,i)=>Math.abs(v-t)<Math.abs(times[best]-t)?i:best,0));
  }
}
type Settings = Pick<Subscription,"channel"|"target_viewers"|"start_delay_seconds"|"ramp_seconds">;
type Snapshot = Settings & {id:string; replaced_at:string};

function duration(n:number) {
  if (!n) return "Off";
  if (n===3600) return "1 hour";
  return [Math.floor(n/60) ? Math.floor(n/60)+" min" : "", n%60 ? n%60+" sec" : ""].filter(Boolean).join(" ");
}

function options(values:number[], current:number) {
  return [...new Set([...values,current])].sort((a,b)=>a-b).map(n=>
    <option key={n} value={n}>{duration(n)}</option>);
}

export function ViewerControls({
  sub,
  refresh,
}: {
  sub: Subscription;
  refresh: () => Promise<void>;
}) {
  const [channel, setChannel] = useState(sub.channel),
    [target, setTarget] = useState(sub.target_viewers),
    [delay, setDelay] = useState(sub.start_delay_seconds),
    [ramp, setRamp] = useState(sub.ramp_seconds),
    [rampStart, setRampStart] = useState(sub.ramp_start_percent),
    [rampEnd, setRampEnd] = useState(sub.ramp_end_percent),
    [fluctuation, setFluctuation] = useState(sub.fluctuation_percent),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  const expired = new Date(sub.expires_at) < new Date();
  const [versions,setVersions] = useState<Snapshot[]>([]);
  const [historyError,setHistoryError] = useState(false);
  const dirty = channel.trim().toLowerCase() !== sub.channel || target !== sub.target_viewers ||
    delay !== sub.start_delay_seconds || ramp !== sub.ramp_seconds ||
    rampStart !== sub.ramp_start_percent || rampEnd !== sub.ramp_end_percent ||
    fluctuation !== sub.fluctuation_percent;
  useEffect(()=>{
    let active=true;
    api<Snapshot[]>("/subscriptions/"+sub.id+"/history")
      .then(rows=>{if(active){setVersions(rows);setHistoryError(false)}})
      .catch(()=>{if(active)setHistoryError(true)});
    return ()=>{active=false};
  },[sub.id,sub.channel,sub.target_viewers,sub.start_delay_seconds,sub.ramp_seconds]);
  function apply(settings:Settings) {
    setChannel(settings.channel);
    setDelay(settings.start_delay_seconds);
    setTarget(settings.target_viewers);
    setRamp(settings.ramp_seconds);
    setRampStart(sub.ramp_start_percent);
    setRampEnd(sub.ramp_end_percent);
    setFluctuation(sub.fluctuation_percent);
    setSaved(false);
    setError("");
  }
  async function save(e: FormEvent) {

    e.preventDefault();
    if (!dirty || busy || expired) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      await api("/subscriptions/" + sub.id, "PATCH", {
        channel,
        targetViewers: target,
        startDelaySeconds: delay,
        rampSeconds: ramp,
        fluctuationPercent: fluctuation,
        rampStartPercent: rampStart,
        rampEndPercent: rampEnd,
      });
      await refresh();
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function toggle() {
    setBusy(true);
    setError("");
    try {
      await api("/subscriptions/" + sub.id, "PATCH", {
        desiredState: sub.desired_state === "running" ? "paused" : "running",
      });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="panel control-panel" id="viewer-controls">
      <div className="panel-heading">
        <h2><SlidersHorizontal size={18} aria-hidden/>Viewer settings</h2>
        <StatusBadge status={sub.status} />
      </div>
      <form onSubmit={save} className="form-stack">
        <label>
          Kick channel
          <div className="channel-input">
            <span>kick.com/</span>
            <input
              aria-label="Kick channel"
              required
              pattern="[a-zA-Z0-9_][a-zA-Z0-9_\-]{1,24}"
              value={channel}
              onChange={(e) => {
                setChannel(e.target.value);
                setSaved(false);
              }}
              disabled={expired}
            />
          </div>
        </label>
        {versions.some(v=>v.channel!==sub.channel) && <div className="recents">Recent
          {[...new Set(versions.map(v=>v.channel))].filter(name=>name!==sub.channel).slice(0,3).map(name=>
            <button type="button" disabled={expired||busy} key={name}
              onClick={()=>{setChannel(name);setSaved(false)}}>{name}</button>)}
        </div>}
        {channel.trim().toLowerCase() !== sub.channel && <ChannelPreview channel={channel} lookup/>}
        <div className="target-box"><div className="range-label">
          <label htmlFor="target">Target connections</label>
          <strong>
            {target}
            <span> / {sub.viewer_limit}</span>
          </strong>
        </div>
        <input
          id="target"
          type="range"
          min="1"
          max={sub.viewer_limit}
          value={target}
          onChange={(e) => {
            setTarget(+e.target.value);
            setSaved(false);
          }}
          disabled={expired}
        />
        </div>
        <div className="form-columns">
          <label>
            Start delay
            <select
              value={delay}
              onChange={(e) => {
                setDelay(+e.target.value);
                setSaved(false);
              }}
              disabled={expired}
            >
              {options(Array.from({length:11},(_,i)=>i*30),delay)}
            </select>
          </label>
          <label>
            Connection ramp
            <select
              value={ramp}
              onChange={(e) => {
                setRamp(+e.target.value);
                setSaved(false);
              }}
              disabled={expired}
            >
              {options([0,15,30,60,120,180,300,600,900,1200,1500,1800,2100,2400,2700,3000,3300,3600],ramp)}
            </select>
          </label>
        </div>
        <div className="form-columns">
          <label>
            Arrival style
            <select
              value={`${rampStart},${rampEnd}`}
              onChange={(e) => {
                const [start, end] = e.target.value.split(",").map(Number);
                setRampStart(start);
                setRampEnd(end);
                setSaved(false);
              }}
              disabled={expired}
            >
              {arrivalStyles.map(([value, label]) => <option key={value} value={value}>{label.split(":")[0]}</option>)}
              {!arrivalStyles.some(([v]) => v === `${rampStart},${rampEnd}`) && (
                <option value={`${rampStart},${rampEnd}`}>Custom ({rampStart} / {rampEnd})</option>
              )}
            </select>
          </label>
          <label>
            Fluctuation
            <span className="variation-field"><input aria-label="Natural fluctuation"
              type="number"
              min={0}
              max={20}
              value={fluctuation}
              onChange={(e) => {
                setFluctuation(+e.target.value);
                setSaved(false);
              }}
              disabled={expired}
            />
            <span aria-hidden>%</span></span>
          </label>
        </div>
        <p className="variation-note">{arrivalStyles.find(([v])=>v===`${rampStart},${rampEnd}`)?.[1].split(": ")[1].replace(/^./, c=>c.toUpperCase()) || "Custom pace"}. {fluctuation ? `Target varies by up to ${fluctuation}%.` : "Fluctuation is off."}</p>
        {error && <Notice error>{error}</Notice>}
        {saved && !dirty && (
          <Notice>
            Settings saved. The worker applies changes within a few seconds.
          </Notice>
        )}
        <div className="control-actions">
          {dirty && <>
            <button className="button primary" disabled={busy || expired}>Save settings</button>
            <button type="button" className="button secondary" disabled={busy} onClick={()=>apply(sub)}>Discard</button>
          </>}
          <button
            type="button"
            className={
              "button " +
              (sub.desired_state === "running" ? "secondary" : "primary")
            }
            style={{gridColumn:"1/-1"}}
            onClick={toggle}
            disabled={busy || expired || (dirty && sub.desired_state!=="running")}
          >
            {!busy && (sub.desired_state==="running" ? <Pause size={16}/> : <Play size={16}/>)}
            {busy
              ? "Updating…"
              : sub.desired_state === "running"
                ? "Pause engine"
                : "Start engine"}

          </button>
        </div>
      </form>
      <details className="versions">
        <summary><History size={16}/> Settings history <span>{versions.length}</span><ChevronDown size={16}/></summary>
        {historyError ? <p>History unavailable.</p> : !versions.length && <p>Previous settings appear here after you save a change.</p>}
        {versions.map(v=><div key={v.id}>
          <div><b>{v.channel}</b> · {v.target_viewers} target
            <small>Delay {duration(v.start_delay_seconds)} · Ramp {duration(v.ramp_seconds)}</small>
            <small>Replaced {new Date(v.replaced_at).toLocaleString()}</small>
          </div>
          <button type="button" className="button secondary" disabled={expired||busy||v.target_viewers>sub.viewer_limit}
            onClick={()=>apply(v)}>Restore</button>
        </div>)}
      </details>
      {sub.last_error && <Notice error>{sub.last_error}</Notice>}
    </div>
  );
}
