import { useEffect, useRef, useState } from "react";
import { Activity, Bell, Clock3, Tv, X } from "lucide-react";
import { api, Subscription } from "./api";
import type { Profile } from "./ChannelPreview";

export function useChannelWatch(sub?: Subscription) {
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
  useEffect(() => {
    if (!slug) return;
    let active = true;
    async function read() {
      try {
        const data = await api<Profile>("/kick/"+slug+"?live=1");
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
    const interval = setInterval(read,61000);
    return () => {active=false;clearTimeout(timer);clearInterval(interval)};
  },[slug,alerts,key]);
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
  return <div className="stream-notice" role="status"><Bell size={17}/>{watch.message}
    <button aria-label="Dismiss notification" onClick={watch.dismiss}><X size={16}/></button>
  </div>;
}

function elapsed(start:string) {
  const seconds = Math.max(0, Math.floor((Date.now()-Date.parse(start))/1000));
  return [Math.floor(seconds/3600), Math.floor(seconds/60)%60,seconds%60]
    .map(n=>String(n).padStart(2,"0")).join(":");
}

export function Monitor({sub,watch,online}:{sub:Subscription;watch:Watch;online:boolean}) {
  const [preview,setPreview] = useState(false);
  const [,tick] = useState(0);
  const running = sub.desired_state==="running" && sub.status!=="expired";
  useEffect(()=>{
    if (!running) return;
    const timer=setInterval(()=>tick(t=>t+1),1000);
    return ()=>clearInterval(timer);
  },[running]);
  const data = watch.profile;
  const stale = watch.error || data?.stale;
  return <section className="panel monitor">
    <header><h2><Activity size={19}/>Session health</h2>
      <span className={online?"ok":""}>● Worker {online?"online":"offline"}</span>
    </header>
    <div className="session-time"><Clock3 size={20}/>
      <strong>{running && sub.session_started_at ? elapsed(sub.session_started_at) : "—"}</strong>
      <small>{running ? sub.session_started_at ? "Since start request" : "Start time unavailable" : "No active session"}</small>
    </div>
    <dl>
      <div><dt>Connected</dt><dd>{sub.active_viewers} / {sub.target_viewers}</dd></div>
      <div><dt>Last engine update</dt><dd>{sub.runtime_at?new Date(sub.runtime_at).toLocaleString():"—"}</dd></div>
      <div><dt>Kick API</dt><dd>{watch.error || (data?.stale?"Cached data":data?"Available":"Checking…")}</dd></div>
      <div><dt>Last Kick reading</dt><dd>{data?new Date(data.updated).toLocaleString():"—"}</dd></div>
    </dl>
    <button type="button" className="watch-switch" role="switch" aria-checked={watch.alerts} onClick={watch.toggle}>
      <Bell size={17}/> Stream notifications <i/>
    </button>
    <p>Show live and offline alerts while this dashboard is open. Checks about once a minute.</p>
    <button type="button" className="button secondary" aria-expanded={preview} onClick={()=>setPreview(!preview)}>
      <Tv size={16}/>{preview?"Close preview":"Preview stream"} · {stale || !data?"Unknown":data.stream?"Live":"Offline"}
    </button>
    {preview && <div className="player">
      <iframe title="Kick stream preview" allowFullScreen src={"https://player.kick.com/"+encodeURIComponent(sub.channel)+"?autoplay=false&muted=true"}/>
      <a target="_blank" rel="noreferrer" href={"https://kick.com/"+sub.channel}>Open {sub.channel} on Kick ↗</a>
    </div>}
  </section>;
}
