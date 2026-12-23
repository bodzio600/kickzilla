import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, ArrowUpRight, Check, ChevronDown, Copy, CreditCard, FlaskConical, RefreshCw, ShoppingBag, Users } from "lucide-react";
import { api, type Plan, type Subscription } from "./api";
import { Notice, PlanCards } from "./components";
import { ChannelPreview } from "./ChannelPreview";
import { channelName } from "./checkerPath";
import "./billing.css";

type Order = {
  id:string; plan:string; amount:number; days:number; channel:string; status:string;
  created_at:string; paid_at:string|null; synced_at:string|null; refunded_amount:number;
  sync_failed:boolean; disputed:boolean;
};
type Config = {
  enabled:boolean; mode:"dry_run"|"stripe_live"|"stripe_test"|"disabled";
  environment:string; live:boolean; stripe:boolean; webhook:boolean;
};
type HistoryData = Config & {orders:Order[]};
type SalesData = Config & {
  items:(Order & {email:string;session_id:string|null;payment_intent:string|null})[];
  stats:{total:number;paid:number;pending:number;revenue:string};hasMore:boolean;
};
const usd=(cents:number)=>"USD $"+(cents/100).toLocaleString("en-US",{minimumFractionDigits:cents%100?2:0});
const date=(s:string)=>new Date(s).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"});
const labels:Record<string,string>={pending:"Pending",test_paid:"Test paid",paid:"Paid",cancelled:"Cancelled",failed:"Failed",refunded:"Refunded"};
function Mode({config}:{config:Config}) {
  const title=!config.enabled?"Checkout disabled":config.live?"Stripe live":config.mode==="dry_run"?"Dry run":"Stripe test";
  return <span className="pay-mode">{config.live?<CreditCard size={16}/>:<FlaskConical size={16}/>}{title}</span>;
}
function State({order:o}:{order:Order}) {
  return <span className={"pay-state "+o.status}>{labels[o.status]||o.status}
    {o.disputed && " · Disputed"}{o.sync_failed && " · Sync failed"}
    {o.refunded_amount>0 && o.status!=="refunded" && " · Refunded "+usd(o.refunded_amount)}
  </span>;
}

export function Billing({plans,sub}:{plans:Plan[];sub?:Subscription}) {
  const [params,setParams]=useSearchParams();
  const [cart,setCart]=useState<HistoryData>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [channel,setChannel]=useState(params.get("channel")||sub?.channel||"");
  const orderId=params.get("order");
  const selected=plans.find(p=>p.id===params.get("plan"));
  const days=params.get("days")==="7"?7:30;
  const slug=channelName(channel);
  const pending=cart?.orders.find(o=>o.status==="pending");
  const result=cart?.orders.find(o=>o.id===orderId);
  const active=cart?.live && sub && sub.plan_id!=="trial" && Date.parse(sub.expires_at)>Date.now();
  const dry=cart?.mode==="dry_run";
  const planName=(id:string)=>plans.find(p=>p.id===id)?.name || id;
  const reset=()=>{setParams({});setError("")};
  async function load(id?:string,action="check") {
    setBusy(true);setError("");
    try {
      const current=await api<HistoryData>(id?"/billing/orders/"+encodeURIComponent(id)+"/"+action:"/billing",id?"POST":"GET");
      setCart(current);
      if(id && action!=="check") setParams({order:id},{replace:true});
    } catch(e) {
      setError((e as Error).message);
      if(id) await api<HistoryData>("/billing").then(setCart).catch(()=>{});
    } finally {setBusy(false)}
  }
  useEffect(()=>{void load(orderId||undefined)},[orderId]);
  useEffect(()=>{
    if(!orderId||result?.status!=="pending"||!cart?.stripe||params.has("cancel")||busy||error)return;
    const timer=setTimeout(()=>void load(orderId),15000);
    return ()=>clearTimeout(timer);
  },[orderId,result?.status,cart?.stripe,params,busy,error]);
  async function pay(planId:string,days:number,channel:string) {
    setError("");setBusy(true);
    try {
      const response=await api<{url:string;id:string}>("/billing/checkout","POST",{planId,days,channel});
      if(dry) setParams({order:response.id});
      else window.location.assign(response.url);
    } catch(e) {
      setError((e as Error).message);
      await api<HistoryData>("/billing").then(setCart).catch(()=>{});
    } finally {setBusy(false)}
  }
  const total=selected && (days===7?selected.weekly:selected.price)*100;
  return <div className="pay-page">
    <div className="page-heading"><h1>{pending?"Review payment":result?"Order details":selected?"Your cart":"Choose a plan"}</h1>
      {cart && <Mode config={cart}/>}</div>
    {error && <Notice error>{error}</Notice>}
    {!cart ? busy?<p role="status">Loading orders…</p>:<button className="button secondary" onClick={()=>load()}>Try again</button> : <>
      {!cart.enabled && <Notice>Checkout is disabled. You can still compare plans.</Notice>}
      {cart.enabled && dry && <p className="pay-note">Local simulation. No real charges or plan activation.</p>}
      {cart.enabled && cart.mode==="stripe_test" && cart.environment==="development" && <TestCard/>}
      {pending ? <section className="panel pay-review">
        <h2>{params.has("cancel")?"Checkout interrupted":dry?"Simulate a payment":"Pending payment"}</h2>
        <p>{planName(pending.plan)} · @{pending.channel} · {pending.days} days</p>
        <strong className="pay-total">{usd(pending.amount)}</strong>
        <div className="pay-actions">
          {dry ? <>
            <button disabled={busy} className="button primary" onClick={()=>load(pending.id,"simulate")}>Simulate success</button>
            <button disabled={busy} className="button secondary" onClick={()=>load(pending.id,"decline")}>Simulate decline</button>
          </> : <>
            <button disabled={busy||!cart.enabled} className="button primary" onClick={()=>pay(pending.plan,pending.days,pending.channel)}>Resume checkout</button>
            <button disabled={busy} className="button secondary" onClick={()=>load(pending.id)}>Check payment</button>
          </>}
          <button disabled={busy} className="button secondary" onClick={()=>load(pending.id,"cancel")}>Cancel order</button>
        </div>
      </section> : result ? <section className="panel pay-review">
        <State order={result}/>
        <h2>{result.status==="paid"?"Payment confirmed":result.status==="test_paid"?"Test payment confirmed":result.status==="failed"?"Payment declined":result.status==="refunded"?"Payment refunded":"Order cancelled"}</h2>
        <p>{planName(result.plan)} · @{result.channel} · {result.days} days · {usd(result.amount)}</p>
        <small>Order {result.id}</small>
        <div className="pay-actions">
          {result.status==="paid" ? <Link className="button primary" to="/dashboard/viewers">Open Viewer engine <ArrowRight size={16}/></Link>
            : <button className="button primary" onClick={reset}>Back to plans</button>}
        </div>
      </section> : active ? <section className="panel pay-review"><h2>{planName(sub.plan_id)} is active</h2>
        <p>Your plan ends on {date(sub.expires_at)}. You can buy another plan after it ends.</p>
        <Link className="button secondary" to="/dashboard/viewers">Open Viewer engine</Link></section>
      : selected ? <form className="pay-cart" onSubmit={e=>{e.preventDefault();void pay(selected.id,days,slug)}}>
        <section className="panel pay-product">
          <div className="pay-line"><h2><ShoppingBag size={20}/>{selected.name}</h2>
            <button type="button" className="pay-link" onClick={reset}>Change plan</button></div>
          <p><Users size={15}/> {selected.viewers} connections · 1 channel</p>
          <label>Kick channel<input required autoComplete="off" autoCapitalize="none" spellCheck={false}
            value={channel} onChange={e=>setChannel(e.target.value)} placeholder="Username or kick.com link"/></label>
          {channel && !/^[a-z0-9_][a-z0-9_-]{1,24}$/.test(slug) ? <small>Use a channel name with 2 to 25 letters, numbers, underscores or hyphens.</small>
            : <ChannelPreview channel={slug} variant="hint"/>}
          <fieldset><legend>Duration</legend>
            {[7,30].map(n=><label key={n} className={"pay-length"+(days===n?" chosen":"")}>
              <input type="radio" name="days" checked={days===n} onChange={()=>setParams({plan:selected.id,days:String(n)},{replace:true})}/>
              <span>{n} days</span><b>${n===7?selected.weekly:selected.price}</b>
              {days===n && <Check size={16}/>}
            </label>)}
          </fieldset>
        </section>
        <section className="panel pay-summary">
          <h2>Order summary</h2>
          <div className="pay-line"><span>Plan</span><b>{selected.name}</b></div>
          <div className="pay-line"><span>Channel</span><b>{slug?"@"+slug:"Enter a channel"}</b></div>
          <div className="pay-line"><span>Access</span><b>{days} days</b></div>
          <div className="pay-line pay-due"><span>Total today</span><strong className="pay-total">{usd(total!)}</strong></div>
          <p>One payment. No automatic renewal.</p>
          {cart.live && <p>Payment replaces any remaining trial. The engine stays paused until you start it.</p>}
          <button className="button primary" disabled={!cart.enabled||busy||!/^[a-z0-9_][a-z0-9_-]{1,24}$/.test(slug)}>
            {busy?"Please wait…":dry?"Review test order":"Continue to Stripe"}<ArrowRight size={16}/></button>
        </section>
      </form> : <PlanCards plans={plans} onChoose={plan=>setParams({plan})}/>}
      {cart.orders.length>0 && <section className="panel pay-history"><h2>Order history</h2>
        {cart.orders.map(o=><button type="button" key={o.id} onClick={()=>setParams({order:o.id})} className="pay-row">
          <span><b>{planName(o.plan)} · {o.days} days</b><small>@{o.channel} · {date(o.created_at)}</small></span>
          <strong>{usd(o.amount)}</strong><State order={o}/><ArrowUpRight size={16}/>
        </button>)}</section>}
    </>}
  </div>;
}

function TestCard() {
  const [message,setMessage]=useState("Copy number");
  const number="4242424242424242";
  async function copy() {
    try {
      await navigator.clipboard.writeText(number);
      setMessage("Copied");
    } catch {
      const field=document.createElement("textarea");
      field.value=number;
      field.style.position="fixed";
      field.style.opacity="0";
      document.body.appendChild(field);
      field.select();
      try {setMessage(document.execCommand("copy")?"Copied":"Select the number to copy")}
      catch {setMessage("Select the number to copy")}
      finally {field.remove()}
    }
  }
  return <aside className="test-card" aria-label="Stripe test card">
    <div><b>Stripe test card</b><code>4242 4242 4242 4242</code>
      <small>Use a future expiry date and any 3-digit CVC. No real charges.</small>
    </div>
    <button className="button secondary" onClick={copy} aria-live="polite">{message==="Copied"?<Check size={16}/>:<Copy size={16}/>}{message}</button>
  </aside>;
}

export function Sales() {
  const [q,setQ]=useState("");
  const [status,setStatus]=useState("");
  const [page,setPage]=useState(1);
  const [data,setData]=useState<SalesData>();
  const [refresh,setRefresh]=useState(0);
  const [error,setError]=useState("");
  const [syncing,setSyncing]=useState("");
  useEffect(()=>{
    let active=true;
    const timer=setTimeout(()=>{
      const params=new URLSearchParams({q,status,page:String(page)});
      api<SalesData>("/billing/admin/orders?"+params).then(res=>{
        if(active) {setData(res);setError("")}
      }).catch(e=>{if(active)setError(e.message)});
    },200);
    return ()=>{active=false;clearTimeout(timer)};
  },[q,status,page,refresh]);
  async function sync(id:string) {
    setSyncing(id);
    try {
      await api("/billing/admin/orders/"+id+"/sync","POST");
      setRefresh(n=>n+1);
    } catch(e) {setError((e as Error).message)}
    finally {setSyncing("")}
  }
  return <div className="pay-page">
    <div className="pay-line"><h2>Payments</h2>{data && <Mode config={data}/>}</div>
    {error && <Notice error>{error}</Notice>}
    {data && <>
      <p className="pay-note">{data.environment==="production"?"Production":"Development"} · {data.stripe?
        data.webhook?"Webhook configured":"Webhook missing. Checking orders via Stripe API.":"Local orders only"}</p>
      <div className="pay-stats">
        {[[data.live?"Sales after refunds":"Test total",usd(Number(data.stats.revenue))],["Orders",data.stats.total],["Paid",data.stats.paid],["Pending",data.stats.pending]].map(([label,value])=>
          <div className="panel" key={label}><small>{label}</small><strong>{value}</strong></div>)}
      </div>
    </>}
    <section className="panel pay-history">
      <div className="pay-filters">
        <input aria-label="Search payments" type="search" placeholder="Email, channel or order ID" value={q} onChange={e=>{setQ(e.target.value);setPage(1)}}/>
        <select aria-label="Payment status" value={status} onChange={e=>{setStatus(e.target.value);setPage(1)}}>
          <option value="">All statuses</option>
          {Object.entries(labels).map(([v,label])=><option key={v} value={v}>{label}</option>)}
          <option value="attention">Needs attention</option>
        </select>
        <button className="button secondary" onClick={()=>setRefresh(n=>n+1)}><RefreshCw size={15}/>Refresh</button>
      </div>
      {data && !data.items.length && <p>No matching orders.</p>}
      {data?.items.map(o=><details key={o.id}>
        <summary className="pay-row"><span><b>{o.email}</b><small>@{o.channel} · {o.plan} · {o.days} days · {date(o.created_at)}</small></span>
          <strong>{usd(o.amount)}</strong><State order={o}/><ChevronDown size={16}/></summary>
        <div className="pay-detail">
          <div>Order {o.id}</div>
          {o.paid_at && <div>Paid {date(o.paid_at)}</div>}
          {o.session_id && <div>Checkout {o.session_id}</div>}
          {o.payment_intent && <a target="_blank" rel="noreferrer" href={"https://dashboard.stripe.com/"+(data.live?"":"test/")+"payments/"+o.payment_intent}>View in Stripe ↗</a>}
          {data.stripe && <div>{o.synced_at ? "Last check "+date(o.synced_at) : "No Stripe check yet"}</div>}
          {data.stripe && o.session_id && <button className="button secondary" disabled={!!syncing} onClick={()=>sync(o.id)}>
            {syncing===o.id?"Checking…":"Sync with Stripe"}</button>}
        </div>
      </details>)}
      {data && (page>1||data.hasMore) && <div className="pay-actions">
        <button className="button secondary" disabled={page===1} onClick={()=>setPage(page-1)}>Previous</button>
        <span>Page {page}</span>
        <button className="button secondary" disabled={!data.hasMore} onClick={()=>setPage(page+1)}>Next</button>
      </div>}
    </section>
  </div>;
}
