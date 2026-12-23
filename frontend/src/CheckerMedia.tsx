import { createPortal } from "react-dom";
import { useCallback, useState } from "react";
import { ArrowUpRight, Clapperboard, Clock3, Eye, Play, Radio, Search, Users } from "lucide-react";
import { ClipPlayer, type Clip } from "./ChannelPreview";
import "./checker-media.css";

export type Video = {
  title:string; startedAt:string; duration:number|null; viewers:number|null; views:number|null;
  live:boolean; category:string; language:string; mature:boolean; page:string|null;
};

function timestamp(item:Video|Clip) {
  const value = "startedAt" in item ? item.startedAt : item.createdAt;
  return Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value) ? value.replace(" ","T")+"Z" : value);
}

function published(item:Video|Clip) {
  const time = timestamp(item);
  if (!Number.isFinite(time)) return "";
  const date = new Date(time);
  return date.toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"})
    + ("startedAt" in item ? " · "+date.toLocaleTimeString(undefined,{hour:"2-digit",minute:"2-digit"}) : "");
}

function duration(seconds:number) {
  const hours = Math.floor(seconds/3600);
  const minutes = Math.floor(seconds/60)%60;
  const pad = (n:number) => String(n).padStart(2,"0");
  return (hours ? hours+":"+pad(minutes) : minutes)+":"+pad(Math.floor(seconds%60));
}

function Broadcast({video}:{video:Video}) {
  const title = video.title || "Untitled broadcast";
  return <article className="cm-broadcast">
    <div>
      <span className="cm-details">
        {video.live && <strong>LIVE</strong>}
        {published(video)}
      </span>
      <h3>{video.page ? <a href={video.page} target="_blank" rel="noreferrer">
        {title} <ArrowUpRight size={14} aria-label="Open on Kick"/>
      </a> : title}</h3>
      <span className="cm-details">{[video.category,video.language,video.mature && "18+"].filter(Boolean).join(" · ")}</span>
    </div>
    <dl>
      <div><dt><Clock3/>Duration</dt><dd>{video.live ? "Live" : video.duration ? duration(video.duration) : "—"}</dd></div>
      <div><dt><Users/>Viewers</dt><dd>{video.viewers?.toLocaleString() ?? "—"}</dd></div>
      <div><dt><Eye/>Views</dt><dd>{video.views?.toLocaleString() ?? "—"}</dd></div>
    </dl>
  </article>;
}

function ClipTile({clip,play}:{clip:Clip;play:(clip:Clip)=>void}) {
  const title = clip.title || "Untitled clip";
  const content = <>
    <span className="clip-thumb">
      <Clapperboard className="cm-placeholder" size={28}/>
      {clip.thumbnail && <img loading="lazy" src={clip.thumbnail} alt="" referrerPolicy="no-referrer"
        onError={e=>{ e.currentTarget.style.display="none"; }}/>}
      {clip.mature && <span className="cm-mature">18+</span>}
      {clip.duration != null && <span className="clip-duration">{duration(clip.duration)}</span>}
      <span className="clip-play"><Play fill="currentColor"/></span>
    </span>
    <b>{title}</b>
    <span className="clip-meta">{[clip.views != null && clip.views.toLocaleString()+" views",published(clip)].filter(Boolean).join(" · ")}</span>
    <span className="clip-meta">{[clip.creator && "By "+clip.creator,clip.category].filter(Boolean).join(" · ")}</span>
  </>;
  return clip.video
    ? <button className="clip" type="button" title={title} onClick={()=>play(clip)}>{content}</button>
    : <a className="clip" title={title} href={clip.page} target="_blank" rel="noreferrer">{content}</a>;
}

type MediaProps = {videos:Video[]|null; clips:Clip[]|null; mode:"clips"|"broadcasts"};

export function CheckerMedia({videos,clips,mode}:MediaProps) {
  const isClips = mode === "clips";
  const data = isClips ? clips : videos;
  const [query,setQuery] = useState("");
  const [category,setCategory] = useState("");
  const [order,setOrder] = useState(isClips ? "views" : "newest");
  const [playing,setPlaying] = useState<Clip>();
  const close = useCallback(()=>setPlaying(undefined),[]);
  const Icon = isClips ? Clapperboard : Radio;
  if (!data?.length) return <div className="cm-empty" role="status">
    <Icon/>{data === null ? "Kick couldn’t load "+mode+". Try again later." : "No "+mode+" available for this channel."}
  </div>;

  const categories = [...new Set(data.map(item=>item.category).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
  const term = query.trim().toLowerCase();
  function rank(item:Video|Clip) {
    if (order === "views") return item.views ?? -1;
    if (order === "duration") return item.duration ?? -1;
    if (order === "viewers" && "viewers" in item) return item.viewers ?? -1;
    const time = timestamp(item);
    return Number.isFinite(time) ? time : -Infinity;
  }
  const visible = data.filter(item=>(!category || item.category === category) && item.title.toLowerCase().includes(term))
    .sort((a,b)=>rank(b)-rank(a));
  return <section className="cm-media" aria-label={isClips ? "Top clips" : "Recent broadcasts"}>
    <div className="cm-filters">
      <div>
        <Search size={16}/>
        <input type="search" aria-label="Search by title" placeholder="Search by title" value={query} onChange={e=>setQuery(e.target.value)}/>
      </div>
      <select aria-label="Filter by category" value={category} onChange={e=>setCategory(e.target.value)}>
        <option value="">All categories</option>
        {categories.map(name=><option key={name}>{name}</option>)}
      </select>
      <select aria-label="Sort by" value={order} onChange={e=>setOrder(e.target.value)}>
        <option value="newest">Newest first</option>
        <option value="views">Most views</option>
        {!isClips && <option value="viewers">Most viewers</option>}
        <option value="duration">Longest first</option>
      </select>
    </div>
    <div className="cm-summary">
      <span role="status">{visible.length} of {data.length} {isClips ? "top clips" : "recent broadcasts"}</span>
      {(category || query) && <button type="button" onClick={()=>{setCategory(""); setQuery("");}}>Clear filters</button>}
    </div>
    {!visible.length ? <div className="cm-empty">No matching {mode}.</div> :
      <div className={isClips ? "cm-grid" : "cm-list"}>
        {visible.map(item=>"id" in item
          ? <ClipTile key={item.id} clip={item} play={setPlaying}/>
          : <Broadcast key={item.page || item.startedAt+item.title} video={item}/>)}
      </div>}
    {playing && createPortal(<ClipPlayer clip={playing} onClose={close}/>, document.body)}
  </section>;
}
