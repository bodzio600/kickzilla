import { readProfile } from "./kickProfile";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { checkerLink } from "./checkerPath";
import { useState, useEffect, useRef, useId } from "react";
import { ArrowUpRight, BadgeCheck, Check, ChevronDown, Clapperboard, Gamepad2, Layers, MessageSquare, Pencil, SlidersHorizontal, Tv, UserRound } from "lucide-react";
import Hls from "hls.js";
import { api } from "./api";

export type Profile = {
  slug:string; name:string; avatar:string; banner?:string; bio:string; followers:number|null;
  verified:boolean; banned:boolean; updated:number; stale?:boolean;
  features:string[]; recent:string[]; chat:string[];
  socials?:{network:string;url:string}[];
  stream:null|{title:string; viewers:number|null; category:string; language:string; mature:boolean; thumbnail?:string; startedAt?:string};
};
export type Clip = {
  id:string; title:string; thumbnail:string; video:string;
  duration:number|null; views:number|null; createdAt:string;
  creator:string; category:string; mature:boolean; page:string;
};

export function ChannelPreview({channel,featured=false,lookup=false,variant}:{channel:string;featured?:boolean;lookup?:boolean;variant?:"hint"}) {
  const slug = channel.trim().toLowerCase();
  if (!/^[a-z0-9_][a-z0-9_-]{1,24}$/.test(slug)) return null;
  if (variant === "hint") return <Hint slug={slug} key={slug}/>;
  return <Preview lookup={lookup} featured={featured} key={slug} slug={slug}/>;
}

function useProfile(slug:string, live:boolean, delay:number) {
  const [data,setData] = useState<Profile>();
  const [error,setError] = useState("");
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const result = await readProfile(slug,live);
        if (active) { setData(result); setError(""); }
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "Preview unavailable");
      }
    }
    const timer = setTimeout(load, delay);
    return () => { active = false; clearTimeout(timer); };
  },[slug,live,delay]);
  return {data,error};
}

export function ChannelResult({slug}:{slug:string}) {
  const {data,error} = useProfile(slug, true, 650);
  const [expanded,setExpanded] = useState(false);
  if (!data) return <div role="status">{error || "Looking up @"+slug+"…"}
    <Link className="checker-shortcut" to={checkerLink(slug)}>Channel Checker <ArrowUpRight size={15}/></Link>
  </div>;
  const live = data.banned ? null : data.stream;
  const status = data.banned ? "Banned" : live ? "Live" : "Offline";
  const updated = new Date(data.updated);
  return <section aria-label="Channel preview">
    <div className="result-identity">
      <a className="result-avatar" aria-label="Open on Kick" href={"https://kick.com/"+slug} target="_blank" rel="noreferrer">
        {data.name.slice(0,1).toUpperCase()}
        {data.avatar && <img src={data.avatar} alt="" referrerPolicy="no-referrer"
          onError={e=>{e.currentTarget.hidden=true}}/>}
      </a>
      <div>
        <strong>{data.name}{data.verified && <BadgeCheck size={17} aria-label="Verified"/>}</strong>
        {data.followers != null && <span>{data.followers.toLocaleString()} followers</span>}
      </div>
      <span className={"result-status "+status.toLowerCase()}>{status}</span>
    </div>
    {live && <div className="result-stream">
      <b>{live.title}</b>
      {[live.viewers != null && live.viewers.toLocaleString()+" watching",live.category,live.language,live.mature && "18+"].filter(Boolean).join(" · ")}
    </div>}
    {data.bio && <p className={expanded ? "" : "short-bio"}>{data.bio}</p>}
    {!!data.recent.length && <div className="result-tags" aria-label="Recent categories">
      {data.recent.map(name=><span key={name}>{name}</span>)}
    </div>}
    <div className="result-actions">
      <button type="button" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
        Details <ChevronDown size={16}/>
      </button>
      <Link to={checkerLink(slug)}>Channel Checker <ArrowUpRight size={16}/></Link>
    </div>
    {expanded && <div className="result-details">
      {!!data.chat.length && <div><b>Chat</b>{data.chat.join(", ")}</div>}
      {!!data.features.length && <div><b>Features</b>{data.features.join(", ")}</div>}
      <small title={updated.toLocaleString()}>{error || (data.stale ? "Cached · Kick unavailable" : "Last checked")} · {updated.toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}</small>
    </div>}
  </section>;
}

function Preview({slug,featured,lookup}:{slug:string;featured:boolean;lookup:boolean}) {
  const [open,setOpen] = useState(featured || lookup);
  const {data,error} = useProfile(slug, open, featured ? 0 : 650);
  return <ChannelCard slug={slug} data={data} error={error} featured={featured} open={open} setOpen={setOpen}/>;
}

// Small live preview shown while typing a channel in the profile editor.
function Hint({slug}:{slug:string}) {
  const {data,error} = useProfile(slug, true, 650);
  if (error) return <div className="channel-hint error">kick.com/{slug} · {error}</div>;
  if (!data) return <div className="channel-hint loading">Checking kick.com/{slug}…</div>;
  const live = data.stream;
  return <div className="channel-hint">
    {data.avatar
      ? <img src={data.avatar} alt="" referrerPolicy="no-referrer" onError={e=>{e.currentTarget.hidden=true}}/>
      : <span className="channel-hint-avatar"/>}
    <div>
      <b>{data.name}{data.verified && " ✓"}</b>
      <span>
        <i className={live && !data.banned ? "hint-dot live" : "hint-dot"}/>
        {data.banned ? "Banned" : live ? "Live" : "Offline"}
        {data.followers != null && <> · {data.followers.toLocaleString()} followers</>}
      </span>
    </div>
  </div>;
}

// "live for 2h 14m" from an ISO start time; empty when the value is unusable.
export function uptime(start:string) {
  const ms = Date.now() - Date.parse(start);
  if (!Number.isFinite(ms) || ms < 0) return "";
  const minutes = Math.floor(ms / 60000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days) return `${days}d ${hours % 24}h`;
  if (hours) return `${hours}h ${minutes % 60}m`;
  return `${minutes}m`;
}
function clipViews(n:number|null) {
  if (n == null) return "";
  if (n >= 1e6) return (n/1e6).toFixed(n >= 1e7 ? 0 : 1)+"M";
  if (n >= 1e3) return (n/1e3).toFixed(n >= 1e4 ? 0 : 1)+"K";
  return String(n);
}
function clipClock(seconds:number|null) {
  if (seconds == null) return "";
  return Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0");
}

export function ChannelCard({slug,data,error,featured=true,open,setOpen,subId,refresh}:{
  slug:string;data?:Profile;error:string;featured?:boolean;open?:boolean;setOpen?:(v:boolean)=>void;
  subId?:string; refresh?:()=>Promise<void>;
}) {
  const [editing,setEditing] = useState(false);
  const [value,setValue] = useState(slug);
  const [busy,setBusy] = useState(false);
  const [editError,setEditError] = useState("");
  useEffect(()=>{ setValue(slug); },[slug]);
  async function saveChannel(e:React.FormEvent) {
    e.preventDefault();
    const next = value.trim().toLowerCase();
    if (!/^[a-z0-9_][a-z0-9_-]{1,24}$/.test(next)) { setEditError("Use a Kick channel name."); return; }
    if (!subId) return;
    setBusy(true); setEditError("");
    try {
      await api("/subscriptions/"+subId, "PATCH", { channel: next });
      setEditing(false);
      await refresh?.();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Could not change channel.");
    } finally { setBusy(false); }
  }
  if (!data) return <section className="kick-preview" role="status"><strong>kick.com/{slug}</strong> · {error || "Checking Kick…"}</section>;
  const live = data.stream;
  if (featured) {
    const art = data.banner || live?.thumbnail || "";
    const viewers = live?.viewers ?? null;
    const since = live?.startedAt ? uptime(live.startedAt) : "";
    const stats = ([
      ["Followers", data.followers != null ? data.followers.toLocaleString() : ""],
      ["Watching", viewers != null ? viewers.toLocaleString() : ""],
      ["Category", live?.category || ""],
      ["Language", live?.language || ""],
    ] as [string,string][]).filter(([,value]) => value);
    return <section className="panel kick-profile" aria-label="Kick channel">
      <div className={"channel-art"+(art?" has-art":"")}
        style={art?{backgroundImage:`linear-gradient(90deg,#101510 3%,#101510ea 30%,#10151066 68%,transparent),url("${art}")`}:undefined}>
        {subId && <div className={editing ? "channel-edit editing" : "channel-edit"}>
          {editing ? <form onSubmit={saveChannel}>
            <span>kick.com/</span>
            <input autoFocus value={value} onChange={e=>setValue(e.target.value)} maxLength={25}
              pattern="[a-zA-Z0-9_][a-zA-Z0-9_-]{1,24}" aria-label="Kick channel" disabled={busy}/>
            <button className="button primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
            <button type="button" className="button secondary" disabled={busy}
              onClick={()=>{ setEditing(false); setEditError(""); setValue(slug); }}>Cancel</button>
          </form>
          : <div className="channel-links">
              <Link className="button secondary" to={checkerLink(slug)}>Channel Checker <ArrowUpRight size={15}/></Link>
              <button type="button" className="button secondary" onClick={()=>setEditing(true)}><Pencil size={14}/> Change channel</button>
            </div>}
          {editing && value.trim().length >= 2 && <ChannelPreview channel={value} variant="hint"/>}
          {editError && <span className="channel-edit-error">{editError}</span>}
        </div>}
        <div className="kick-identity">
          {data.avatar ? <img src={data.avatar} alt="" referrerPolicy="no-referrer"
            onError={e=>{e.currentTarget.hidden=true}}/> : null}
          <div>
            <span className={live && !data.banned ? "air live" : "air"}>
              ● {data.banned ? "Banned" : live ? "Live" : "Offline"}
            </span>
            <h2><a href={"https://kick.com/"+slug} target="_blank" rel="noreferrer">{data.name}{data.verified && <BadgeCheck size={19} aria-label="Verified"/>}<ArrowUpRight size={18}/></a></h2>
            <span className="kick-tagline">
              {live ? <>kick.com/{slug}{since && <> · live for {since}</>}</>
                : data.followers != null ? <><b>{data.followers.toLocaleString()}</b> followers</> : "kick.com/"+slug}
            </span>
          </div>
        </div>
        {live && <p className="channel-stream-title" title={live.title}>{[live.title,live.mature && "18+"].filter(Boolean).join(" · ")}</p>}
      </div>
      {live && !!stats.length && <div className="channel-stats">
        {stats.map(([name,value]) => <div key={name}><span>{name}</span><strong>{value}</strong></div>)}
      </div>}
      <ChannelDetails key={slug} data={data} error={error} slug={slug}/>
    </section>;
  }
  return <section className="kick-preview">
    <a href={"https://kick.com/"+slug} target="_blank" rel="noreferrer">
      {data.avatar && <img loading="lazy" referrerPolicy="no-referrer" src={data.avatar} alt="" width="38" height="38"/>}
      <strong>{data.name}{data.verified && " ✓"} ↗</strong>
    </a>
    {data.followers !== null && <div>{data.followers.toLocaleString()} followers</div>}
    {data.banned && <strong>Channel banned</strong>}
    <details open={open} onToggle={e=>setOpen?.(e.currentTarget.open)}>
      <summary>Stream & channel details</summary>
      <small>{error || (data.stale ? "Cached · Kick unavailable" : "Last checked")} · {new Date(data.updated).toLocaleString()}</small>
      <div><b>{live ? "Live" : "Offline"}</b>{live?.viewers != null && " · "+live.viewers.toLocaleString()+" watching"}</div>
      {live && <div>{[live.title,live.category,live.language,live.mature && "18+"].filter(Boolean).join(" · ")}</div>}
      {data.bio && <div>{data.bio}</div>}
      {!!data.recent.length && <div>Recent categories · {data.recent.join(", ")}</div>}
      {!!data.chat.length && <div>Chat · {data.chat.join(", ")}</div>}
      <div>{data.features.join(" · ")}</div>
    </details>
  </section>;
}

function ChannelDetails({data,error,slug}:{data:Profile;error:string;slug:string}) {
  const updated = new Date(data.updated);
  const hasAbout = !!(data.bio || data.socials?.length);
  const id = useId();
  const [open,setOpen] = useState<"details"|"clips"|"stream"|null>(null);
  const [clips,setClips] = useState<Clip[]>();
  const [clipError,setClipError] = useState("");
  const loading = useRef(false);

  async function toggleClips() {
    setOpen(open === "clips" ? null : "clips");
    if (open === "clips" || clips || loading.current) return;
    loading.current = true;
    setClipError("");
    try {
      setClips(await api<Clip[]>("/kick/"+slug+"/clips"));
    } catch (e) {
      setClipError(e instanceof Error ? e.message : "Clips unavailable");
    } finally {
      loading.current = false;
    }
  }

  return <div className="channel-info">
    <div className="channel-tabs">
      <button type="button" aria-expanded={open==="details"} aria-controls={id+"-details"}
        onClick={()=>setOpen(open==="details" ? null : "details")}>
        <SlidersHorizontal size={17} aria-hidden="true"/>
        Channel details
        <ChevronDown size={16} aria-hidden="true"/>
      </button>
      <button type="button" aria-expanded={open==="clips"} aria-controls={id+"-clips"} onClick={toggleClips}>
        <Clapperboard size={17} aria-hidden="true"/>
        Top clips
        <ChevronDown size={16} aria-hidden="true"/>
      </button>
      <button type="button" aria-expanded={open==="stream"} aria-controls={id+"-stream"}
        onClick={()=>setOpen(open==="stream" ? null : "stream")}>
        <Tv size={17} aria-hidden="true"/>
        Preview stream
        <ChevronDown size={16} aria-hidden="true"/>
      </button>
      <small className={error || data.stale ? "is-stale" : undefined} title={updated.toLocaleString()}>
        {error || (data.stale ? "Cached" : "Updated")} · {updated.toLocaleString(undefined,
          updated.toDateString() === new Date().toDateString()
            ? {hour:"2-digit",minute:"2-digit"}
            : {dateStyle:"short",timeStyle:"short"})}
      </small>
    </div>
    <div className="channel-drawer" id={id+"-details"} inert={open!=="details"}>
      <div>
        <div className="channel-facts">
          {hasAbout && <div className="channel-about">
            <h3><UserRound size={16}/>About the channel</h3>
            {data.bio && <p>{data.bio}</p>}
            {!!data.socials?.length && <div className="channel-socials">
              {data.socials.map(s => <a key={s.network} href={s.url} target="_blank" rel="noreferrer">
                {s.network === "youtube" ? "YouTube" : s.network === "tiktok" ? "TikTok" : s.network}<ArrowUpRight size={14}/>
              </a>)}
            </div>}
          </div>}
          <dl>
            {!!data.recent.length && <div>
              <dt><Gamepad2 size={16}/>Recent categories</dt>
              <dd>{data.recent.map(name => <span key={name}>{name}</span>)}</dd>
            </div>}
            <div>
              <dt><Layers size={16}/>Channel features</dt>
              <dd>{data.features.length
                ? data.features.map(name => <span key={name}><Check size={14}/>{name}</span>)
                : "None listed"}</dd>
            </div>
            <div>
              <dt><MessageSquare size={16}/>Chat restrictions</dt>
              <dd>{data.chat.length
                ? data.chat.map(name => <span className="chat-rule" key={name}>{name}</span>)
                : "No restrictions"}</dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
    <div className="channel-drawer" id={id+"-clips"} inert={open!=="clips"}>
      <div>
        <ClipsPanel clips={clips} error={clipError}/>
      </div>
    </div>
    <div className="channel-drawer" id={id+"-stream"} inert={open!=="stream"}>
      <div>
        {open==="stream" && <div className="player">
          <iframe title="Kick stream preview" allowFullScreen src={"https://player.kick.com/"+encodeURIComponent(slug)+"?autoplay=false&muted=true"}/>
          <a target="_blank" rel="noreferrer" href={"https://kick.com/"+slug}>Open {slug} on Kick <ArrowUpRight size={15}/></a>
        </div>}
      </div>
    </div>
  </div>;
}

function ClipsPanel({clips,error}:{clips?:Clip[];error:string}) {
  const [playing,setPlaying] = useState<Clip>();
  return <>
    {error ? <p className="clips-empty">{error}</p>
      : !clips ? <p className="clips-empty">Loading clips…</p>
      : !clips.length ? <p className="clips-empty">No clips yet.</p>
      : <div className="clips-grid">
          {clips.map(clip => <button type="button" className="clip" key={clip.id} onClick={()=>setPlaying(clip)}>
            <span className="clip-thumb">
              {clip.thumbnail && <img loading="lazy" src={clip.thumbnail} alt="" referrerPolicy="no-referrer"/>}
              {clip.duration != null && <span className="clip-duration">{clipClock(clip.duration)}</span>}
              <span className="clip-play" aria-hidden="true">▶</span>
            </span>
            <b>{clip.title}</b>
            <span className="clip-meta">{clipViews(clip.views)} views{clip.creator ? " · "+clip.creator : ""}</span>
          </button>)}
        </div>}
    {playing && <ClipPlayer clip={playing} onClose={()=>setPlaying(undefined)}/>}
  </>;
}

export function ClipPlayer({clip,onClose}:{clip:Clip;onClose:()=>void}) {
  const video = useRef<HTMLVideoElement>(null);
  const [failed,setFailed] = useState(false);
  useEffect(() => {
    const element = video.current;
    let hls: Hls | undefined;
    if (element) {
      if (Hls.isSupported() && /\.m3u8(?:[?#]|$)/i.test(clip.video)) {
        hls = new Hls({ enableWorker: true });
        hls.on(Hls.Events.ERROR, (_,event)=>{ if (event.fatal) setFailed(true); });
        hls.attachMedia(element);
        hls.loadSource(clip.video);
      } else {
        element.src = clip.video;
      }
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); hls?.destroy(); };
  },[clip,onClose]);
  return createPortal(<div className="clip-modal" role="dialog" aria-modal="true" aria-label={clip.title} onClick={onClose}>
    <div className="clip-modal-body" onClick={e=>e.stopPropagation()}>
      <button type="button" className="clip-close" aria-label="Close clip" onClick={onClose}>✕</button>
      <video ref={video} hidden={failed} controls autoPlay playsInline onError={()=>setFailed(true)}/>
      {failed && <p role="alert">This clip couldn’t play here. Open it on Kick to try there.</p>}
      <div className="clip-modal-meta">
        <b>{clip.title}</b>
        <span>{clipViews(clip.views)} views{clip.creator ? " · "+clip.creator : ""}{clip.category ? " · "+clip.category : ""}</span>
        <a href={clip.page} target="_blank" rel="noreferrer">Open on Kick ↗</a>
      </div>
    </div>
  </div>, document.body);
}
