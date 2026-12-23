import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Bell, Clock3, Radio, Server, Tv, Users, X } from "lucide-react";
import type { Subscription } from "./api";
import { readProfile } from "./kickProfile";
import { statusLabel } from "./components";
import type { Profile } from "./ChannelPreview";

export function useChannelWatch(sub: Subscription | undefined, visible: boolean) {
  const slug = sub?.channel;
  const key = "kick-alerts-" + sub?.id;
  const [alerts, setAlerts] = useState(false);
  const [message, setMessage] = useState("");
  const [profile, setProfile] = useState<Profile>();
  const [error, setError] = useState("");
  const last = useRef<boolean | undefined>(undefined);
  useEffect(() => {
    setAlerts(localStorage.getItem(key) === "on");
    last.current = undefined;
    setProfile(undefined);
    setError("");
    setMessage("");
  }, [key,slug]);
  const monitor = visible || alerts;
  useEffect(() => {
    if (!slug || !monitor) return;
    let active = true;
    async function read(poll=false) {
      if (document.hidden && !alerts) return;
      try {
        const data = await readProfile(slug!,true,poll);
        if (!active) return;
        setProfile(data);
        setError("");
        if (data.stale) return;
        const live = !!data.stream;
        if (alerts && last.current !== undefined && last.current !== live)
          setMessage(slug + (live ? " is live now." : " ended the stream."));
        last.current = live;
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "Kick unavailable");
      }
    }
    const timer = setTimeout(read,0);
    const interval = setInterval(()=>void read(true),61000);
    const resume = () => { if (!document.hidden) void read(); };
    document.addEventListener("visibilitychange",resume);
    return () => {
      active=false;
      clearTimeout(timer);
      clearInterval(interval);
      document.removeEventListener("visibilitychange",resume);
    };
  },[slug,alerts,key,monitor]);
  return {profile:profile?.slug===slug ? profile : undefined,error,message,alerts,
    dismiss:()=>setMessage(""),
    toggle:()=>{
      localStorage.setItem(key,alerts?"off":"on");
      setAlerts(!alerts);
      setMessage("");
    }};
}

type Watch = ReturnType<typeof useChannelWatch>;

export function StreamNotice({watch}:{watch:Watch}) {
  if (!watch.message) return null;
  return <div className="stream-notice" role="status"><Bell size={19}/><span>{watch.message}</span>
    <button aria-label="Dismiss notification" onClick={watch.dismiss}><X size={16}/></button>
  </div>;
}

function elapsed(start:string) {
  const seconds = Math.max(0, Math.floor((Date.now()-Date.parse(start))/1000));
  return [Math.floor(seconds/3600), Math.floor(seconds/60)%60,seconds%60]
    .map(n=>String(n).padStart(2,"0")).join(":");
}

function ReadingTime({value}:{value?:string|number|null}) {
  const date = value == null ? null : new Date(value);
  if (!date || !Number.isFinite(date.getTime())) return <small>No reading yet</small>;
  const today = date.toDateString() === new Date().toDateString();
  return <small>Updated <time dateTime={date.toISOString()} title={date.toLocaleString()}>
    {date.toLocaleString(undefined, today ? {timeStyle:"medium"} : {dateStyle:"medium",timeStyle:"short"})}
  </time></small>;
}

export function Monitor({sub,watch,online}:{sub:Subscription;watch:Watch;online:boolean}) {
  const [preview,setPreview] = useState(false);
  const [,tick] = useState(0);
  const running = sub.desired_state==="running" && sub.status!=="expired";
  const start = running && sub.session_started_at && Number.isFinite(Date.parse(sub.session_started_at))
    ? sub.session_started_at : null;
  useEffect(()=>{
    if (!start) return;
    const timer=setInterval(()=>tick(t=>t+1),1000);
    return ()=>clearInterval(timer);
  },[start]);

  const data = watch.profile;
  const stale = !!watch.error || !!data?.stale;
  const apiState = stale ? (data ? "Cached" : "Unavailable") : data ? "Available" : "Checking…";
  const status = running && !online ? "worker_offline" : sub.status;
  const issue = ["worker_offline","capacity_limit","lookup_error","connection_error"].includes(status);
  const connected = sub.active_viewers;
  const target = sub.target_viewers;
  const progress = target > 0 ? Math.min(100, Math.max(0, connected / target * 100)) : 0;
  const stream = !data || stale ? "Unknown" : data.stream ? "Live" : "Offline";

  return <section className="panel monitor" aria-label="Session health">
    <header>
      <h2>Session health</h2>
      <span className={"health-state "+(issue ? "warn" : running && status==="running" ? "ok" : "")}>
        {status === "ramping" ? "Connecting" : statusLabel(status)}
      </span>
    </header>
    <div className="health-summary">
      <div className="health-count">
        <span><Users size={15}/>{online ? "Connected" : "Last count"}</span>
        <strong>{connected.toLocaleString()} <small>/ {target.toLocaleString()}</small></strong>
      </div>
      <div className="session-time">
        <span><Clock3 size={15}/>{running ? "Since start request" : "Session time"}</span>
        <strong className={start ? "" : "inactive"}>{start ? elapsed(start) : running ? "Unknown" : "Inactive"}</strong>
      </div>
      <div className="health-progress" aria-hidden="true">
        <div><i style={{width:progress+"%"}}/></div>
        {target > 0 && <span>{Math.floor(progress)}%</span>}
      </div>
    </div>
    <dl className="health-readings">
      <div>
        <dt><Server size={17}/><span>Worker<ReadingTime value={sub.runtime_at}/></span></dt>
        <dd className={online?"ok":"warn"}>{online?"Online":"Offline"}</dd>
      </div>
      <div>
        <dt><Radio size={17}/><span>Kick API<ReadingTime value={data?.updated}/></span></dt>
        <dd className={stale?"warn":data?"ok":""}>{apiState}</dd>
      </div>
    </dl>
    {watch.error && <p className="health-error" role="status">{watch.error}</p>}
    <button type="button" className="watch-switch" role="switch" aria-checked={watch.alerts} onClick={watch.toggle}>
      <Bell size={17}/><span>Stream notifications
        <small>Checks for live and offline changes every minute while this dashboard is open.</small>
      </span><i/>
    </button>
    <button type="button" className="button secondary health-preview" aria-expanded={preview} onClick={()=>setPreview(!preview)}>
      <Tv size={16}/>{preview?"Close preview":"Preview stream"}
      <span className={stream==="Live"?"ok":""}>{stream}</span>
    </button>
    {preview && <div className="player">
      <iframe title="Kick stream preview" allowFullScreen src={"https://player.kick.com/"+encodeURIComponent(sub.channel)+"?autoplay=false&muted=true"}/>
      <a target="_blank" rel="noreferrer" href={"https://kick.com/"+sub.channel}>Open {sub.channel} on Kick <ArrowUpRight size={15}/></a>
    </div>}
  </section>;
}
