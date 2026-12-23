import { memo, useMemo } from "react";
import type { Subscription } from "./api";
import "./worker-map.css";

const Orbits = memo(function Orbits({capacity,count}:{capacity:number;count:number}) {
  const rings=useMemo(()=>{
    const size=Math.max(1,capacity);
    const n=Math.min(8,Math.ceil(Math.sqrt(size/10)));
    const radii=Array.from({length:n},(_,i)=>n===1?101:69+63*i/(n-1));
    const total=radii.reduce((sum,r)=>sum+r,0);
    let offset=0;
    return radii.map((radius,i)=>{
      const start=offset;
      offset=i===n-1?size:offset+Math.round(size*radius/total);
      const length=offset-start;
      const r=Math.min(5.5,capacity>300?2.45:capacity>150?3.2:4.7,2*radius/length);
      return {radius,dots:Array.from({length},(_,j)=>{
        const angle=(j+i*.27)*2*Math.PI/length-Math.PI/2;
        return {id:start+j,r,cx:radius*Math.cos(angle),cy:radius*Math.sin(angle)};
      })};
    });
  },[capacity]);
  return <svg viewBox="-145 -145 290 290" aria-hidden="true">
    {rings.map(({radius,dots})=><g key={radius}>
      <circle r={radius} fill="none" stroke="#304035" strokeDasharray="2 4"/>
      {dots.map(({id,...props})=><circle key={id} {...props} className={id<count?"orbit-on":"orbit-off"}/>)}
    </g>)}
    <circle r="51" fill="#121a14" stroke="#334535"/>
    <circle r="51" fill="none" stroke="#83fa52" strokeWidth="2" strokeLinecap="round"
      transform="rotate(-90)" pathLength="100" strokeDasharray={100*count/capacity+" 100"}/>
  </svg>;
});

export function WorkerMap({sub,online}:{sub:Subscription;online:boolean}) {
  const count=sub.active_viewers;
  const target=sub.target_viewers;
  const capacity=Math.max(1,target,count);
  const stale=!online||sub.status==="worker_offline";
  const paused=sub.desired_state==="paused"||sub.status==="expired";
  const status=stale?"Offline":paused?"Paused":"Live";
  return <section className="panel worker-map" aria-label="Worker connections">
    <header><h2>Worker connections</h2><span className={status==="Live"?"is-live":""}>{status}</span></header>
    <div className="orbit">
      <Orbits capacity={capacity} count={count}/>
      <div className="orbit-total"><strong>{count}</strong>Connected</div>
    </div>
    <div className="orbit-key"><span>1 dot per session</span>
      <span>Target <b>{target}</b></span></div>
  </section>;
}
