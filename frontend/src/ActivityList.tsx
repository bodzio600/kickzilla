import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDownToLine, ArrowUpRight, ChevronDown, CircleAlert, CreditCard,
  History, Info, Pause, Play, Radio, Search, SlidersHorizontal, Square, Zap,
} from "lucide-react";
import type { Event } from "./api";
import { checkerLink } from "./checkerPath";
import "./activity.css";

const updates = new Map([
  ["Viewer configuration updated.", {title:"Viewer settings saved", Icon:SlidersHorizontal}],
  ["Viewer engine start requested.", {title:"Start requested", Icon:Play}],
  ["Viewer engine pause requested.", {title:"Pause requested", Icon:Pause}],
  ["Viewer connections stopped.", {title:"Viewer connections stopped", Icon:Square}],
  ["Stream is live. Starting viewer connections.", {title:"Live stream detected", detail:"The engine started connecting viewers.", Icon:Radio}],
  ["Payment confirmed. Plan activated and paused.", {title:"Payment confirmed", detail:"Your plan is active. The engine is paused.", Icon:CreditCard}],
  ["Free viewer trial activated. Press Start to connect.", {title:"Free trial activated", detail:"Select Start engine to connect.", Icon:Zap}],
]);

function describe(event:Event) {
  const message = event.message;
  if (event.level !== "error") return updates.get(message) ?? {title:message,Icon:Info};
  let title = "Viewer engine error";
  if (message.startsWith("Channel not found")) title = "Channel not found";
  else if (message.startsWith("Channel lookup")) title = "Couldn’t load the channel";
  else if (/viewer token/i.test(message)) title = "Couldn’t get a viewer token";
  else if (/timed out/i.test(message)) title = "Connection timed out";
  else if (message === "Viewer socket closed.") title = "Viewer connection closed";
  return {title, Icon:CircleAlert, detail:message};
}

function exportEvents(events:Event[]) {
  const file = new Blob([JSON.stringify(events,null,2)],{type:"application/json"});
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = "kickzilla-activity.json";
  link.click();
  URL.revokeObjectURL(link.href);
}

function dayLabel(date:Date) {
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return "Today";
  today.setDate(today.getDate()-1);
  if (date.toDateString() === today.toDateString()) return "Yesterday";
  return date.toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"});
}

function EventRow({event,compact}:{event:Event;compact:boolean}) {
  const {title,Icon,detail} = describe(event);
  const date = new Date(event.created_at);
  const error = event.level === "error";
  return <li className={"event-row"+(error?" has-error":"")}>
    <span className="log-icon"><Icon size={18} aria-hidden="true"/></span>
    <div className="log-message">
      <div className="log-title">
        <strong>{title}</strong>
        {error && <span>Error</span>}
      </div>
      {detail && !error && <p>{detail}</p>}
      <div className="log-meta">
        {event.channel && <Link className="event-channel" to={checkerLink(event.channel)}>
          @{event.channel}<ArrowUpRight size={13} aria-hidden="true"/>
        </Link>}
        <time dateTime={event.created_at} title={date.toLocaleString()}>
          {compact && dayLabel(date)+" · "}
          {date.toLocaleTimeString(undefined,{hour:"2-digit",minute:"2-digit",second:"2-digit"})}
        </time>
      </div>
      {error && <details>
        <summary>Technical details <ChevronDown size={14}/></summary>
        <code>{detail}</code>
      </details>}
    </div>
  </li>;
}

export function ActivityList({events,compact=false}:{events:Event[];compact?:boolean}) {
  const [filter,setFilter] = useState("all");
  const [query,setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const matches = term ? events.filter(event=>{
    const {title,detail} = describe(event);
    return [title,detail,event.message,"@"+event.channel].join(" ").toLowerCase().includes(term);
  }) : events;
  const errors = matches.filter(e=>e.level==="error").length;
  const filters = [["all","All",matches.length],["info","Updates",matches.length-errors],["error","Errors",errors]] as const;
  const filtered = matches.filter(e=>filter==="all" || (filter==="error") === (e.level==="error"));
  const groups = new Map<string,Event[]>();
  for (const event of filtered) {
    const key = compact ? "Recent activity" : dayLabel(new Date(event.created_at));
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key)!.push(event);
  }
  return <section className={"activity-log"+(compact?" compact":"")}>
    {!compact && <header className="log-heading">
      <h1>Activity <em>log</em></h1>
      <button className="button secondary" disabled={!filtered.length} onClick={()=>exportEvents(filtered)}
        title="Download the visible events as JSON">
        <ArrowDownToLine size={16}/>Export
      </button>
    </header>}
    <div className="log-panel">
      {compact ? <header className="log-recent">
        <h2>Recent activity</h2>
        <Link to="/dashboard/activity">View all <ArrowUpRight size={16}/></Link>
      </header> : <div className="log-tools">
        <div role="group" aria-label="Filter events" className="log-filters">
          {filters.map(([value,label,count])=><button key={value} aria-pressed={filter===value} onClick={()=>setFilter(value)}>
            {label}<span>{count}</span>
          </button>)}
        </div>
        <label><Search size={17} aria-hidden="true"/>
          <input type="search" aria-label="Search activity" placeholder="Search events or channels" value={query} onChange={e=>setQuery(e.target.value)}/>
        </label>
      </div>}
      {!filtered.length && <div className="log-empty" role="status">
        <History size={24}/>
        <strong>{!events.length?"No activity yet":term?"No matching events":"No "+(filter==="error"?"errors":"updates")+" in recent activity"}</strong>
        {!events.length ? <Link to="/dashboard/viewers">Open Viewer engine <ArrowUpRight size={15}/></Link>
          : <button onClick={()=>{setFilter("all");setQuery("")}}>Show all events</button>}
      </div>}
      {Array.from(groups,([day,items])=><div key={day}>
        {!compact && <h2 className="log-date">{day}<span>{items.length}</span></h2>}
        <ul>{items.map(event=><EventRow key={event.id} event={event} compact={compact}/>)}</ul>
      </div>)}
      {!compact && events.length===50 && <p className="log-limit">Showing the latest 50 events for this account.</p>}
    </div>
  </section>;
}
