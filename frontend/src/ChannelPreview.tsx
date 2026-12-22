import { useState, useEffect } from "react";
import { api } from "./api";

export type Profile = {
  slug:string; name:string; avatar:string; bio:string; followers:number|null;
  verified:boolean; banned:boolean; updated:number; stale?:boolean;
  features:string[]; recent:string[]; chat:string[];
  stream:null|{title:string; viewers:number|null; category:string; language:string; mature:boolean};
};

export function ChannelPreview({channel,featured=false,lookup=false}:{channel:string;featured?:boolean;lookup?:boolean}) {
  const slug = channel.trim().toLowerCase();
  return /^[a-z0-9_][a-z0-9_-]{1,24}$/.test(slug) ? <Preview lookup={lookup} featured={featured} key={slug} slug={slug}/> : null;
}

function Preview({slug,featured,lookup}:{slug:string;featured:boolean;lookup:boolean}) {
  const [data,setData] = useState<Profile>();
  const [error,setError] = useState("");
  const [open,setOpen] = useState(featured || lookup);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const result = await api<Profile>("/kick/"+slug+(open?"?live=1":""));
        if (active) { setData(result); setError(""); }
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "Preview unavailable");
      }
    }
    const timer = setTimeout(load, featured ? 0 : 650);
    const interval = open ? setInterval(() => {
      if (!document.hidden) void load();
    }, 61000) : undefined;
    return () => {active = false; clearTimeout(timer); clearInterval(interval);};
  },[slug,open,featured]);
  return <ChannelCard slug={slug} data={data} error={error} featured={featured} open={open} setOpen={setOpen}/>;
}

export function ChannelCard({slug,data,error,featured=true,open,setOpen}:{
  slug:string;data?:Profile;error:string;featured?:boolean;open?:boolean;setOpen?:(v:boolean)=>void
}) {
  if (!data) return <section className="kick-preview" role="status"><strong>kick.com/{slug}</strong> · {error || "Checking Kick…"}</section>;
  const live = data.stream;
  if (featured) return <section className="panel kick-profile" aria-label="Kick channel">
    <div className="channel-art">
      <div className="kick-identity">
        {data.avatar ? <img src={data.avatar} alt="" referrerPolicy="no-referrer"
          onError={e=>{e.currentTarget.hidden=true}}/> : null}
        <div>
          <span className={live && !data.banned ? "air live" : "air"}>
            ● {data.banned ? "Banned" : live ? "Live" : "Offline"}
          </span>
          <h2><a href={"https://kick.com/"+slug} target="_blank" rel="noreferrer">{data.name}{data.verified && " ✓"} ↗</a></h2>
          <span><b>{data.followers?.toLocaleString() ?? "—"}</b> followers
            {live?.viewers != null && <> · <b>{live.viewers.toLocaleString()}</b> watching</>}</span>
        </div>
      </div>
      {live && <p>{[live.title,live.category,live.language,live.mature && "18+"].filter(Boolean).join(" · ")}</p>}
      {!!data.recent.length && <div className="categories"><span>Recent categories</span>
        {data.recent.map((name,i)=><span key={i}>{name}</span>)}</div>}
    </div>
    <details className="channel-info">
      <summary>Channel details <small>{error || (data.stale ? "Cached" : "Updated")} · {new Date(data.updated).toLocaleString()}</small></summary>
      {data.bio && <p>{data.bio}</p>}
      <p><b>Channel features</b> {data.features.join(" · ") || "None listed"}</p>
      <p><b>Chat restrictions</b> {data.chat.join(" · ") || "None listed"}</p>
    </details>
  </section>;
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
