import { memo, useId, useMemo } from "react";
import type { Subscription } from "./api";
import "./worker-map.css";

const Orbits = memo(function Orbits({capacity,count}:{capacity:number;count:number}) {
  const gem=useId();
  // Coordinates follow the gold bezel in the square throne artwork.
  const rings=useMemo(()=>{
    const n=Math.min(8,Math.ceil(Math.sqrt(capacity/32)));
    const radii=Array.from({length:n},(_,i)=>n===1?116:88+36*i/(n-1));
    const total=radii.reduce((sum,r)=>sum+r,0);
    let offset=0;
    return radii.map((radius,i)=>{
      const start=offset;
      offset=i===n-1?capacity:offset+Math.round(capacity*radius/total);
      const length=offset-start;
      const size=Math.min(18,2.7*radius/length,n===1?18:16/(n-1));
      return {radius,gems:Array.from({length},(_,j)=>{
        const angle=(j+i*.5)*360/length;
        return {id:start+j,transform:`rotate(${angle}) translate(0 -${radius}) scale(${size})`};
      })};
    });
  },[capacity]);
  return <svg viewBox="0 0 600 600" aria-hidden="true">
    <defs>
      <g id={gem}>
        <path d="M0 -1 .74 0 0 1 -.74 0Z" fill="currentColor" stroke="#cfac68" strokeWidth=".08"/>
        <path d="M0 -1 .74 0 -.74 0Z" fill="white" opacity=".38"/>
        <path d="M0 -1 0 1 -.74 0Z" opacity=".32"/>
        <path d="M0 -.53 .39 0 0 .53 -.39 0Z" fill="white" opacity=".52"/>
      </g>
    </defs>
    <g transform="translate(300 396)">
      {rings.map(({radius,gems})=><g key={radius}>
        <circle r={radius} fill="none" stroke="#806537" strokeWidth="2"/>
        {gems.map(({id,transform})=><use key={id} href={`#${gem}`} transform={transform}
          className={id<count?"orbit-on":"orbit-off"}/>)}
      </g>)}
      <circle r="74" fill="none" stroke="#384130" strokeWidth="4"/>
      {count>0&&<circle r="74" fill="none" stroke="#a2ff55" strokeWidth="4" strokeLinecap="round"
        transform="rotate(-90)" pathLength="100" strokeDasharray={100*count/capacity+" 100"}/>}
    </g>
  </svg>;
});

export function WorkerMap({sub,online}:{sub:Subscription;online:boolean}) {
  const count=sub.active_viewers;
  const target=sub.target_viewers;
  const capacity=Math.max(1,target,count);
  const stale=!online||sub.status==="worker_offline";
  const paused=sub.desired_state==="paused"||sub.status==="expired";
  const status=stale?"Offline":paused?"Paused":"Live";
  return <section className="panel worker-map" data-status={status} aria-label="Worker connections">
    <header><h2>Worker connections</h2><span className={status==="Live"?"is-live":""}>{status}</span></header>
    <div className="orbit">
      <div className="throne">
      <div className="throne-fire" aria-hidden="true">
        {Array.from({length:16},(_,i)=><i key={i} style={{
          left:(i%2?96:4)+(i%7-3)*2+"%", bottom:8+i*17%60+"%",
          animationDelay:-i*.71+"s",animationDuration:2+i%4*.52+"s"
        }}/>)}
      </div>
      <Orbits capacity={capacity} count={count}/>
      <div className="orbit-total"><strong>{count}</strong>Connected</div>
      </div>
    </div>
    <div className="orbit-key"><span>1 gem per session</span>
      <span>Target <b>{target}</b></span></div>
  </section>;
}
