import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Egg, Zap, Crown, Layers, CalendarDays, ArrowRight, ArrowUpRight, Check, ChevronDown, Copy, CreditCard, FlaskConical, RefreshCw, ShoppingBag, Users } from "lucide-react";
import { api, type Plan, type Subscription } from "./api";
import { Notice } from "./components";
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
type Renewal = Order & {has_access:boolean;renewal_status:string;period_end:string;cancel_at_end:boolean;
  attempts:number;next_attempt:string|null;invoice_url:string|null};
type HistoryData = Config & {adminTestAccess?:boolean;orders:Order[];renewal?:Renewal};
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

function ExplorePlans({plans,cart,paid,initialDays}:{plans:Plan[];cart?:HistoryData;paid?:Subscription;initialDays:number}) {
  const [period,setPeriod]=useState(initialDays);
  const navigate=useNavigate();
  const current=cart?.renewal?.plan ?? paid?.plan_id;
  const pending=cart?.orders.some(order=>order.status==="pending");
  const icons=[Egg,Zap,Crown];
  return <section className="pay-page catalogue">
    <header className="catalogue-head">
      <div><h1>Explore plans</h1><p>Choose how many connections you need for one Kick channel.</p></div>
      <div className="period" role="group" aria-label="Billing period">
        {[7,30].map(n=><button key={n} aria-pressed={period===n} onClick={()=>setPeriod(n)}>{n} days</button>)}
      </div>
    </header>
    <div className="plan-list">{plans.map((p,i)=>{
      const Icon=icons[i]||Layers;
      const same=current===p.id;
      const price=period===7?p.weekly:p.price;
      return <article className={"plan-tile"+(same?" my-plan":!current&&p.id==="mega"?" featured-plan":"")} key={p.id}>
        <div className="plan-symbol"><Icon size={24}/>{same && <span>{cart?.renewal&&!cart.live?"Test plan":"Current plan"}</span>}</div>
        <h2>{p.name}</h2>
        <div className="plan-cost"><strong>${price}</strong> / {period} days</div>
        <small>${(price/period).toFixed(2)} per day</small>
        <div className="plan-limit"><Users size={18}/>Up to {p.viewers} connections</div>
        <ul>{["1 Kick channel","Start delay and arrival speed","Adjustable connection target","Live session stats","Settings history and restore","Channel profiles and clips"].map(text=>
          <li key={text}><Check size={15}/>{text}</li>)}</ul>
        {current || pending ? same||pending ?
          <Link className="button primary" to="/dashboard/billing">{pending?"Review order":"Manage billing"}<ArrowRight size={16}/></Link>
          : <small className="plan-wait">Available after your plan ends</small>
          : <button className={"button "+(p.id==="mega"?"primary":"secondary")} disabled={!cart?.enabled}
            onClick={()=>navigate("/dashboard/billing?plan="+p.id+"&days="+period)}>Choose {p.name}<ArrowRight size={16}/></button>}
      </article>
    })}</div>
    <div className="catalogue-foot">
      <small>{cart && !cart.enabled?"Checkout is currently unavailable.":`Prices in USD. Subscriptions renew every ${period} days until you turn off renewal.`}</small>
      <Link to="/dashboard/billing">View billing <ArrowRight size={15}/></Link>
    </div>
  </section>;
}

export function Billing({plans,sub,explore}:{plans:Plan[];sub?:Subscription;explore?:boolean}) {
  const [params,setParams]=useSearchParams();
  const [cart,setCart]=useState<HistoryData>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [channel,setChannel]=useState(params.get("channel")||sub?.channel||"");
  const orderId=explore?null:params.get("order");
  const current=sub && Date.parse(sub.expires_at)>Date.now()?sub:undefined;
  const paid=current?.plan_id!=="trial"?current:undefined;
  const renewal=cart?.renewal;
  const selected=!renewal && !paid ? plans.find(p=>p.id===params.get("plan")) : undefined;
  async function manage(action:"stop"|"resume"|"refresh") {
    if(!renewal) return;
    setBusy(true);setError("");
    try {setCart(await api<HistoryData>("/billing/renewal/"+renewal.id+"/"+action,"POST"))}
    catch(e){setError((e as Error).message)}
    finally{setBusy(false)}
  }
  const choose=(plan:string)=>{setChannel(sub?.channel||"");setParams({plan,days:"30"})};
  const days=params.get("days")==="7"?7:30;
  const slug=channelName(paid?.channel||channel);
  const pending=cart?.orders.find(o=>o.status==="pending");
  const result=cart?.orders.find(o=>o.id===orderId);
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
      const response=await api<{url:string;id:string}>("/billing/checkout","POST",{planId,days,channel,recurring:true});
      if(dry) setParams({order:response.id});
      else window.location.assign(response.url);
    } catch(e) {
      setError((e as Error).message);
      await api<HistoryData>("/billing").then(setCart).catch(()=>{});
    } finally {setBusy(false)}
  }
  const total=selected && (days===7?selected.weekly:selected.price)*100;
  if(explore) return <>
    {error && <Notice error>{error}</Notice>}
    <ExplorePlans plans={plans} cart={cart} paid={paid} initialDays={days}/>
  </>;
  return <div className="pay-page billing-home">
    <div className="page-heading"><h1>{pending?"Review payment":result?"Order details":selected?"Your cart":"Billing"}</h1>
      <div className="billing-links">{cart && <Mode config={cart}/>}
        {!selected && <Link to="/dashboard/plans">Explore plans <ArrowRight size={15}/></Link>}</div></div>
    {error && <Notice error>{error}</Notice>}
    {!cart ? busy?<p role="status">Loading orders…</p>:<button className="button secondary" onClick={()=>load()}>Try again</button> : <>
      {renewal && !result && <section className="panel membership">
        <div className="member-title"><span className="member-icon"><Layers size={24}/></span>
          <div><small>{cart.live?"Subscription":"Test subscription"}</small>
          <h2>{planName(renewal.plan)} <span className={"pay-state "+(renewal.attempts?"pending":"")}>
            {renewal.attempts?"Payment due":renewal.cancel_at_end?"Renewal off":renewal.renewal_status==="active"?(renewal.has_access?"Active":cart.live?"Check access":"Test only"):renewal.renewal_status.replace("_"," ")}</span></h2></div>
          <button className="button secondary" disabled={busy} onClick={()=>manage("refresh")}><RefreshCw size={15}/>Refresh</button>
        </div>
        <div className="member-info">
          <div><small>Kick channel</small><b>@{renewal.has_access&&current?current.channel:renewal.channel}</b></div>
          <div><small>Subscription price</small><b>{usd(renewal.amount)} every {renewal.days} days</b></div>
          <div><small>{renewal.attempts?"Next retry":renewal.cancel_at_end?"Ends on":"Next payment"}</small>
            <b>{renewal.attempts?renewal.next_attempt?date(renewal.next_attempt):"Not scheduled":date(renewal.period_end)}</b></div>
        </div>
        {renewal.has_access ? <Link className="pay-link" to="/dashboard/viewers">Open Viewer engine <ArrowRight size={15}/></Link>
          : !cart.live && <p>This test payment has no Viewer engine access.{cart.adminTestAccess?" Refresh to check the latest invoice.":" Only administrators can run the engine with a test plan."}</p>}
        {renewal.attempts>0 && <p>Payment attempts: {renewal.attempts}. {renewal.next_attempt?"Stripe will retry automatically.":"Check the invoice to resolve the payment."} Access requires a paid invoice.</p>}
        <div className="pay-actions">
          {renewal.invoice_url && <a className="button primary" href={renewal.invoice_url}>Review invoice <ArrowUpRight size={16}/></a>}
          <button className="button secondary" disabled={busy} onClick={()=>manage(renewal.cancel_at_end?"resume":"stop")}>
            {renewal.cancel_at_end?"Resume auto-renewal":"Turn off auto-renewal"}</button>
          <small>{renewal.attempts?"Turning off renewal does not cancel an outstanding invoice.":"You keep access until the end of the paid period."}</small>
        </div>
      </section>}
      {!pending && !result && !selected && (!renewal || (!renewal.has_access && current)) && <section className="panel membership">
        <div className="member-title">
          <span className="member-icon"><Layers size={24}/></span>
          <div><small>{current?"Current plan":sub?"Previous plan":"Your membership"}</small>
          <h2>{sub?(sub.plan_id==="trial"?"Free trial":planName(sub.plan_id)):"No plan yet"}
          {sub && <span className={"pay-state "+(current?"":"cancelled")}>{current?"Active":"Expired"}</span>}</h2></div>
          {!renewal && !paid && sub && sub.plan_id!=="trial" && plans.some(p=>p.id===sub.plan_id) &&
            <button className="button primary" disabled={!cart.enabled} onClick={()=>choose(sub.plan_id)}>Buy again<ArrowRight size={16}/></button>}
        </div>
        {sub ? <div className="member-info">
          <div><small>Kick channel</small><b>@{sub.channel}</b></div>
          <div><small>Connection limit</small><b>{sub.viewer_limit.toLocaleString()}</b></div>
          <div><small>{current?"Access until":"Expired on"}</small><b><CalendarDays size={15}/>{date(sub.expires_at)}</b></div>
        </div> : <p>Choose a plan for one Kick channel. Subscriptions renew every 7 or 30 days.</p>}
        {paid && <p>Your prepaid plan will not renew automatically. Subscribe when it expires.</p>}
      </section>}
      {!cart.enabled && <Notice>Checkout is disabled. You can still compare plans.</Notice>}
      {cart.enabled && dry && <p className="pay-note">Local simulation. No real charges or plan activation.</p>}
      {(selected || pending) && cart.enabled && cart.mode==="stripe_test" && cart.environment==="development" && <TestCard/>}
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
          {renewal?.has_access && result.status==="test_paid" && <Link className="button secondary" to="/dashboard/viewers">Open Viewer engine</Link>}
          {result.status==="paid" && <button className="button secondary" onClick={reset}>Manage billing</button>}
          {result.status==="paid" ? <Link className="button primary" to="/dashboard/viewers">Open Viewer engine <ArrowRight size={16}/></Link>
            : <button className="button primary" onClick={reset}>Back to billing</button>}
        </div>
      </section>      : selected ? <form className="pay-cart" onSubmit={e=>{e.preventDefault();void pay(selected.id,days,slug)}}>
        <section className="panel pay-product">
          <div className="pay-line"><h2><ShoppingBag size={20}/>{selected.name}</h2>
            <Link className="pay-link" to={"/dashboard/plans?days="+days}>Change plan</Link></div>
          <p><Users size={15}/> {selected.viewers} connections · 1 channel</p>
          <label>Kick channel<input readOnly={!!paid} required autoComplete="off" autoCapitalize="none" spellCheck={false}
            value={paid?.channel||channel} onChange={e=>setChannel(e.target.value)} placeholder="Username or kick.com link"/></label>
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
          <div className="pay-line"><span>Renews</span><b>Every {days} days</b></div>
          <div className="pay-line pay-due"><span>Total today</span><strong className="pay-total">{usd(total!)}</strong></div>
          <p>{dry?"Simulation only.":cart.live?"Automatic renewal.":"Test subscription. No real charges."} {usd(total!)} every {days} days until cancelled. Turn off renewal in Billing.</p>
          {cart.live && <p>{paid?"Your channel settings and engine status stay the same.":(current?"This purchase ends your free trial. ":"")+"The engine starts paused."}</p>}
          <button className="button primary" disabled={!cart.enabled||busy||!/^[a-z0-9_][a-z0-9_-]{1,24}$/.test(slug)}>
            {busy?"Please wait…":dry?"Review test order":"Continue to Stripe"}<ArrowRight size={16}/></button>
        </section>
      </form> : null}
      {!selected && !result && <section className="panel pay-history"><h2>Payment history</h2>
        {!cart.orders.length && <p>No payments yet.</p>}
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
