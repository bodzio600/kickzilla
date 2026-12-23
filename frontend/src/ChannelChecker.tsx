import { rememberProfile } from "./kickProfile";
import { memo, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowUpRight, BadgeCheck, CalendarDays, ChartColumn, Clapperboard, Clock3,
  Eye, History, Radio, RefreshCw, Search, SlidersHorizontal, Users, Video as VideoIcon,
} from "lucide-react";
import type { DashboardData } from "./api";
import { uptime, type Clip, type Profile } from "./ChannelPreview";
import { CheckerMedia, type Video } from "./CheckerMedia";
import { CheckerStats, getStats } from "./CheckerStats";
import { channelName, checkerLink } from "./checkerPath";
import "./checker.css";

type Info = Profile & {
  channelId:number|null; userId:number|null; createdAt:string; discord:string;
  settings:Record<string,boolean|null>; followingMinutes:number|null; slowSeconds:number|null;
  stream: null | {tags:string[]};
};
type Result = {info:Info; videos:Video[]|null; clips:Clip[]|null};
function followingTime(minutes:number) {
  if (minutes > 0 && minutes % 1440 === 0) return minutes / 1440 + "d";
  if (minutes > 0 && minutes % 60 === 0) return minutes / 60 + "h";
  return minutes + " min";
}
const invalid = "Enter a Kick username or profile link. Names use 2–30 letters, numbers, underscores or hyphens.";
function historyFor(key:string):string[] {
  try {
    const list = JSON.parse(localStorage.getItem(key) || "[]");
    return list.filter((name:unknown)=>typeof name === "string" && channelName(name) === name).slice(0,6);
  } catch { return []; }
}

export function ChannelChecker({data}:{data:DashboardData}) {
  const [params,setParams] = useSearchParams();
  const raw = params.get("channel") || "";
  const slug = channelName(raw);
  const historyKey = "checker-recent-" + data.user.id;
  const [query,setQuery] = useState(raw);
  const [recent,setRecent] = useState(()=>historyFor(historyKey));
  const [attempt,retry] = useState(0);
  const [inputError,setInputError] = useState("");
  const [error,setError] = useState("");
  const [result,setResult] = useState<Result>();
  const own = [...new Set(data.subscriptions.map(s=>s.channel))];
  const previous = recent.filter(s=>!own.includes(s) && s!==slug);
  useEffect(()=>{
    setQuery(raw);
    setInputError("");
    setError(raw && !slug ? invalid : "");
    setResult(undefined);
    window.scrollTo(0,0);
    if (!slug) return;
    const controller = new AbortController();
    async function lookup() {
      try {
        const response = await fetch("/api/channel-checker/"+slug,{signal:controller.signal});
        if (!response.ok) {
          const messages:Record<number,string> = {
            404:"Channel not found. Check the spelling and try again.",
            422:invalid, 429:"Too many lookups. Please wait a minute and try again.",
            401:"Your session expired. Sign in again to check a channel."
          };
          throw new Error(messages[response.status] || "Kick is unavailable. Try again shortly.");
        }
        const payload:Result = await response.json();
        if (controller.signal.aborted) return;
        rememberProfile(payload.info);
        setResult(payload);
        const next = [slug,...historyFor(historyKey).filter(s=>s!==slug)].slice(0,6);
        setRecent(next);
        try { localStorage.setItem(historyKey,JSON.stringify(next)); } catch { /* Private browsing */ }
      } catch (e) {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Could not load this channel.");
      }
    }
    const timer = setTimeout(lookup, 50);
    return ()=>{clearTimeout(timer);controller.abort()};
  },[raw,slug,attempt,historyKey]);

  const shortcuts = (names:string[],label:string) => names.length > 0 && <div className="cc-links">
    <strong>{label}</strong>
    {names.map(name=><Link to={checkerLink(name)} key={name}>@{name}</Link>)}
  </div>;
  const busy = !!slug && !result && !error;
  return <div className="cc">
    <div className={raw ? "cc-search" : "cc-search cc-start"}>
      <h1>Channel <em>Checker</em></h1>
      {!raw && <p>Explore a Kick profile, see when they stream and discover their most viewed clips.</p>}
      <form onSubmit={event=>{
        event.preventDefault();
        const channel = channelName(query);
        if (!channel) { setInputError(invalid); return; }
        if (channel===raw) retry(n=>n+1);
        else setParams({channel});
      }}>
        <Search size={19}/>
        <input aria-label="Kick username or link" placeholder="Username or Kick link" autoComplete="off"
          value={query} spellCheck={false} autoCapitalize="none" maxLength={256}
          onChange={e=>{setQuery(e.target.value); setInputError("")}}/>
        <button className="button primary" disabled={busy && slug===channelName(query)}>
          {busy ? "Check" : raw && slug && slug===channelName(query) ? <><RefreshCw size={15}/>Refresh</> : "Check channel"}
        </button>
      </form>
    </div>
    {(inputError || error) && <div className="cc-error" role="alert">{inputError || error}</div>}
    {!raw && <div className="cc-suggestions">
      {shortcuts(own,"Your channels")}
      {shortcuts(previous,"Recent searches")}
      {shortcuts(["xqc","westcol","adinross"].filter(s=>!own.includes(s)&&!previous.includes(s)),"Try a channel")}
    </div>}
    {busy && <div className="cc-loading" role="status"><Radio/> Checking @{slug}…</div>}
    {result && result.info.slug === slug && <ProfileView key={slug} result={result}/>}
  </div>;
}

const ProfileView = memo(function ProfileView({result}:{result:Result}) {
  const {info,clips,videos} = result;
  const [mode,setMode] = useState<"overview"|"broadcasts"|"clips">("overview");
  const live = info.banned ? null : info.stream;
  const stats = getStats(videos || []);
  const views = clips?.flatMap(c=>c.views==null ? [] : [c.views]);
  const topClip = views?.length ? Math.max(...views) : null;
  const banner = info.banner || "/assets/hero.jpg";
  const url = "https://kick.com/"+info.slug;
  const status = info.banned ? "Banned" : live ? "Live" : "Offline";
  const since = live?.startedAt && uptime(live.startedAt);
  const metrics = [
    ["Followers",info.followers,Users],
    ["Avg. viewers",stats.average,Eye],
    ["Streams / week",stats.weekly,CalendarDays],
    ["Hours streamed",stats.hours,Clock3],
  ] as const;
  const tabs = [
    ["overview","Overview",ChartColumn,null],
    ["broadcasts","Broadcasts",VideoIcon,videos?.length],
    ["clips","Top clips",Clapperboard,clips?.length],
  ] as const;
  return <>
    <section className="cc-card cc-profile">
      <div className="cc-cover" style={{backgroundImage:'linear-gradient(90deg,#0b100def,#0b100d50),linear-gradient(0deg,#131614,transparent 95%),url("'+banner+'")'}}>
        <div className="cc-avatar">{info.name.slice(0,1).toUpperCase()}
          {info.avatar && <img alt="" src={info.avatar} referrerPolicy="no-referrer" onError={e=>e.currentTarget.hidden=true}/>}
        </div>
        <div>
          <div className="cc-badges"><span className={"result-status "+status.toLowerCase()}>{status}</span>
            {info.features.includes("Affiliate") && <span>Affiliate</span>}
          </div>
          <h2>{info.name}{info.verified && <BadgeCheck aria-label="Verified"/>}</h2>
          <span>@{info.slug}{info.channelId!=null && " · ID "+info.channelId}</span>
        </div>
        <a className="button secondary" href={url} target="_blank" rel="noreferrer">Open on Kick <ArrowUpRight size={16}/></a>
      </div>
      <div className="cc-about">
        {info.bio && <p>{info.bio}</p>}
        <div className="cc-links">
          {info.socials?.map(s=><a href={s.url} key={s.network} target="_blank" rel="noreferrer">
            {s.network==="youtube" ? "YouTube" : s.network==="tiktok" ? "TikTok" : s.network} <ArrowUpRight size={14}/>
          </a>)}
          {info.discord && <span>Discord · {info.discord}</span>}
        </div>
      </div>
      <div className="cc-metrics">{metrics.map(([name,value,Icon])=>
        <div key={name}><span><Icon size={15}/>{name}</span>
          <strong>{value?.toLocaleString(undefined,{maximumFractionDigits:name==="Avg. viewers"?0:1}) ?? "—"}</strong>
        </div>)}
      </div>
      <div className="cc-caption">
        <span>{videos===null ? "Broadcast data unavailable" : stats.count+" completed broadcasts · Recorded viewer counts, not peaks"}</span>
        <span className={info.stale?"cc-stale":""}>{info.stale?"Cached":"Checked"} · {new Date(info.updated).toLocaleTimeString()}</span>
      </div>
    </section>
    {live && <a className="cc-live cc-card" href={url} target="_blank" rel="noreferrer">
      {live.thumbnail && <img src={live.thumbnail} alt="" onError={e=>e.currentTarget.hidden=true}/>}
      <div><strong><Radio size={16}/> Live {since && "for "+since}{live.viewers!=null && " · "+live.viewers.toLocaleString()+" watching"}</strong>
        <h3>{live.title || "Watch on Kick"} <ArrowUpRight size={16}/></h3>
        {[live.category,live.language,live.mature && "18+",...live.tags].filter(Boolean).join(" · ")}
      </div>
    </a>}
    <div className="cc-tabs" role="group" aria-label="Channel sections">
      {tabs.map(([key,title,Icon,n])=><button key={key} aria-pressed={mode===key} onClick={()=>setMode(key)}>
        <Icon size={17}/>{title}{n!=null && <span>{n}</span>}
      </button>)}
    </div>
    {mode==="overview" ? <>
      <CheckerStats videos={videos} topClip={topClip}/>
      <section className="cc-options">
        <div className="cc-card">
          <h3><History size={17}/>Channel history</h3>
          {info.createdAt && <p>On Kick since approximately {new Date(info.createdAt).toLocaleDateString(undefined,{dateStyle:"medium"})} (based on chat creation).</p>}
          {info.userId!=null && <p>User ID · {info.userId}</p>}
          <h4>Recent categories</h4>
          <div className="cc-links">{info.recent.length ? info.recent.map(name=><span key={name}>{name}</span>) : "None listed"}</div>
        </div>
        <div className="cc-card">
          <h3><SlidersHorizontal size={17}/>Channel & chat settings</h3>
          <dl>{Object.entries(info.settings).map(([name,value])=><div key={name}>
            <dt>{name}</dt><dd className={value ? "enabled":""}>{value==null?"—":value?"On":"Off"}
              {value && name==="Followers only" && info.followingMinutes!=null && " · "+followingTime(info.followingMinutes)}
              {value && name==="Slow mode" && info.slowSeconds!=null && " · "+info.slowSeconds+"s"}
            </dd>
          </div>)}</dl>
        </div>
      </section>
    </> : <CheckerMedia key={mode} mode={mode} clips={clips} videos={videos}/>}
  </>;
});
