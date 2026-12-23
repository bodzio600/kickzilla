import { useEffect, useState } from "react";
import { Mail, MessageCircle, Send } from "lucide-react";
import { api } from "./api";
import { Notice } from "./components";
import "./notification-settings.css";

const events = [
  ["purchase","New purchase","A live payment is confirmed."],
  ["renewal","Renewal","A recurring invoice is paid."],
  ["refund","Full refund","A live order is fully refunded."],
  ["test","Test payment","Stripe test mode or a simulation."],
] as const;
const destinations = [
  ["discord","Discord",MessageCircle,"Set DISCORD_WEBHOOK_URL"],
  ["email","Email",Mail,"Set ADMIN_NOTIFICATION_EMAIL and SMTP"],
] as const;
type Channels = Record<"discord"|"email",boolean>;
type Config = {ready:Channels; settings:Record<string,Channels>};
const path="/admin/notifications";

export function NotificationSettings() {
  const [config,setConfig]=useState<Config>();
  const [busy,setBusy]=useState("");
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  useEffect(()=>{
    api<Config>(path).then(setConfig).catch(e=>setError(e.message));
  },[]);
  async function change(medium:keyof Channels,kind?:string) {
    if (!config || busy) return;
    setBusy(medium);
    setError("");
    setMessage("");
    try {
      if (kind) {
        setConfig(await api<Config>(path,"PATCH",{medium,kind,enabled:!config.settings[kind][medium]}));
      } else {
        await api(path+"/test","POST",{medium});
        setMessage(medium==="discord"?"Test sent to Discord.":"Test email sent.");
      }
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(""); }
  }
  return <section className="admin-alerts">
    <h2>Payment notifications</h2>
    <p>Choose which updates reach your team. Changes save automatically. Account emails are unaffected.</p>
    {error && <Notice error>{error}</Notice>}
    {message && <Notice>{message}</Notice>}
    {!config && !error && <p>Loading settings…</p>}
    {config && <div className="alert-destinations">
      {destinations.map(([medium,title,Icon,hint])=>{
        const ready=config.ready[medium];
        return <article className="panel" key={medium}>
          <header><Icon size={22}/><h3>{title}</h3>
            <span className={ready?"configured":""}>{ready?"Configured":"Setup needed"}</span>
          </header>
          {!ready && <p>{hint} in .env</p>}
          {events.map(([kind,label,detail])=>{
            const on=config.settings[kind][medium];
            return <button key={kind} type="button" className="alert-toggle" role="switch"
              aria-label={title+" · "+label} aria-checked={on} disabled={!!busy||(!ready&&!on)}
              onClick={()=>change(medium,kind)}>
              <span>{label}<small>{detail}</small></span><i/>
            </button>;
          })}
          <button type="button" className="button secondary full" disabled={!ready||!!busy}
            onClick={()=>change(medium)}><Send size={15}/>Send test {medium==="discord"?"message":"email"}</button>
        </article>;
      })}
    </div>}
  </section>;
}
