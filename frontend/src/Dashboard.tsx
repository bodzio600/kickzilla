import { ActivityList } from "./ActivityList";
import { ChannelChecker } from "./ChannelChecker";
import { channelName, checkerLink, checkerPath } from "./checkerPath";
import { Monitor, StreamNotice, useChannelWatch } from "./ChannelWatch";
import { ChannelPreview, ChannelCard, ChannelResult } from "./ChannelPreview";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, NavLink, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  Activity,

  ArrowRight,
  ArrowUpRight,
  CircleHelp,
  CreditCard,
  ExternalLink,
  Eye,
  LayoutDashboard,
  LogOut,
  Menu, Search, ScanSearch,
  Radio,
  Settings,
  Shield,
  X,
  Zap,
} from "lucide-react";
import { api, DashboardData, Plan, User } from "./api";
import { AdminPanel } from "./AdminPanel";
import {
  Brand,
  Notice,
  PlanCards,
  Unavailable,
  ViewerChart,
  ViewerControls,
} from "./components";
const navItems = [
  ["/dashboard", "Overview", LayoutDashboard],
  ["/dashboard/viewers", "Viewer engine", Eye],
  [checkerPath, "Channel Checker", ScanSearch],
  ["/dashboard/activity", "Activity log", Activity],
  ["/dashboard/billing", "Plans & billing", CreditCard],
  ["/dashboard/support", "Support", CircleHelp],
  ["/dashboard/settings", "Settings", Settings],
] as const;
export function Dashboard({
  user,
  plans,
  onLogout,
  onUser,
}: {
  user: User;
  plans: Plan[];
  onLogout: () => void;
  onUser: (u: User) => void;
}) {
  const [data, setData] = useState<DashboardData>(),
    [error, setError] = useState(""),
    [mobile, setMobile] = useState(false);
  const location = useLocation();
  const tab = location.pathname.split("/")[2] || "overview";
  const refresh = useCallback(async () => {
    try {
      const d = await api<DashboardData>("/dashboard");
      setData(d);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [tab]);
  useEffect(() => {
    // Live dashboard: re-fetch every 2s, but chain the next tick after the
    // previous refresh settles so a slow request never piles up overlapping
    // calls. Pauses while the tab is hidden, resumes on focus.
    let active = true;
    let timer = 0;
    const tick = async () => {
      if (!document.hidden) await refresh();
      if (active) timer = window.setTimeout(tick, 2000);
    };
    void tick();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [refresh]);
  useEffect(() => {
    setMobile(false);
  }, [tab]);
  async function logout() {
    try {
      await api("/auth/logout", "POST");
      onLogout();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const sub = data?.subscriptions[0];
  const watch = useChannelWatch(sub, tab === "viewers" || tab === "overview");
  const online = sub?.desired_state === "running" ? sub.observed_viewers : null;
  const viewers = online ?? (watch.error || watch.profile?.stale ? null : watch.profile?.stream?.viewers);
  if (tab==="overview" && location.hash==="#viewer-controls") return <Navigate to="/dashboard/viewers" replace/>;
  const plan =
    sub?.plan_id === "trial"
      ? "Free trial"
      : plans.find((p) => p.id === sub?.plan_id)?.name || "No plan yet";
  return (
    <div className="dashboard-shell">
      {tab === "viewers" && watch.profile?.banner && (
        <div
          className="dashboard-bg"
          aria-hidden="true"
          style={{backgroundImage:`linear-gradient(180deg,#0b100de6,#0b100d4d 32%,#0b100d4d 68%,#0b100de6),url("${watch.profile.banner}")`}}
        />
      )}
      <aside className={"sidebar " + (mobile ? "mobile-open" : "")}>
        <div className="sidebar-top">
          <Brand />
          <button
            className="icon-button mobile-only"
            onClick={() => setMobile(false)}
            aria-label="Close navigation"
          >
            <X size={20} />
          </button>
        </div>
        <div className="workspace">
          <img src="/assets/avatars/rex.png" alt="" />
          <div>
            <b>{data?.user.display_name || user.display_name}’s city</b>
            <span>Personal workspace</span>
          </div>
          <span className="workspace-dot" />
        </div>
        <span className="nav-label">CONTROL ROOM</span>
        <nav>
          {navItems.slice(0, 4).map(([to, label, Icon]) => (
            <NavLink end={to === "/dashboard"} key={to} to={to}>
              <Icon size={18} />
              {label}
              {label === "Viewer engine" && <span className="nav-live" />}
            </NavLink>
          ))}
        </nav>
        <span className="nav-label">YOUR WORKSPACE</span>
        <nav>
          {navItems.slice(4).map(([to, label, Icon]) => (
            <NavLink key={to} to={to}>
              <Icon size={18} />
              {label}
            </NavLink>
          ))}
          {(data?.user ?? user).is_admin && (
            <NavLink to="/dashboard/admin">
              <Shield size={18} />
              Administration
            </NavLink>
          )}
        </nav>
        <div className="sidebar-bottom">
          <div className="upgrade-card">
            <img src="/assets/emotes/hype.png" alt="" />
            <b>A bigger monster?</b>
            <p>Find a plan that fits your next chapter.</p>
            <Link to="/dashboard/billing">
              Explore plans <ArrowUpRight size={15} />
            </Link>
          </div>
          <Link to="/status" className="sidebar-health">
            <span
              className={"status-dot " + (data?.worker.online ? "online" : "")}
            />{" "}
            {data?.worker.online ? "Worker online" : "Worker offline"}{" "}
            <ExternalLink size={12} />
          </Link>
          <button className="user-card" onClick={logout} title="Sign out">
            <span className="initial">
              {user.display_name.slice(0, 1).toUpperCase()}
            </span>
            <span>
              <b>{data?.user.display_name || user.display_name}</b>
              <small>{plan}</small>
            </span>
            <LogOut size={16} />
          </button>
        </div>
      </aside>
      <nav className="dock" aria-label="Quick navigation">
        {navItems.slice(0,5).map(([to,label,Icon],i) =>
          <NavLink key={to} to={to} end={i===0} aria-label={label}><Icon size={19}/>{["Home","Viewers","Checker","Activity","Billing"][i]}</NavLink>)}
        <button onClick={()=>setMobile(true)}><Menu size={19}/>More</button>
      </nav>
      {mobile && (
        <button
          className="sidebar-shade"
          onClick={() => setMobile(false)}
          aria-label="Close navigation"
        />
      )}
      <div className="dashboard-body">
        <header className="dashboard-header">
          <div>
            <button
              className="icon-button mobile-only"
              onClick={() => setMobile(true)}
              aria-label="Open navigation"
            >
              <Menu size={20} />
            </button>
            <span className="breadcrumb">
              Workspace <span>/</span>{" "}
              <b>
                {tab === "admin"
                  ? "Administration"
                  : navItems.find(([p]) => p === location.pathname)?.[1] || "Overview"}
              </b>
            </span>
          </div>
          <div>
            <ChannelSearch />
            <Link to="/status" className="header-status">
              <span
                className={
                  "status-dot " + (data?.worker.online ? "online" : "")
                }
              />
              {data ? (data.worker.online ? "Worker online" : "Worker offline") : "Checking worker"}
            </Link>
            <span className="header-divider" />
            <span className="initial small">
              {user.display_name.slice(0, 1).toUpperCase()}
            </span>
          </div>
        </header>
        <main className="dashboard-main">
          <StreamNotice watch={watch}/>
          {error && <Notice error>{error}</Notice>}
          {!data ? (
            <div className="loading">Waking the control room…</div>
          ) : (
            <>
              {tab === "overview" && (
                <>
                  <div className="page-heading overview-heading">
                    <div>
                      <h1>Welcome back, <em>{data.user.display_name.split(" ")[0]}.</em></h1>

                    </div>
                    <Link to={"/dashboard/viewers"+location.search} className="button primary">
                      Viewer engine <ArrowRight size={16}/>
                    </Link>
                  </div>
                  {sub ? (
                    <>
                  <div className="stats-grid">
                    <Metric
                      label="Connected sessions"
                      value={sub.active_viewers.toLocaleString()}
                      icon={<Eye size={18} />}
                      foot={`Target · ${sub.target_viewers.toLocaleString()}`}
                      progress={{ current: sub.active_viewers, target: sub.target_viewers }}
                    />
                    <Metric
                      label="Kick viewers"
                      value={viewers?.toLocaleString() ?? "—"}
                      icon={<Radio size={18} />}
                      foot={viewers == null ? "No current reading" : "Online now"}
                    />
                    <Metric
                      label="Engine status"
                      value={statusLabelShort(sub.status)}
                      icon={<Activity size={18} />}
                      foot={sub.desired_state === "paused" || sub.status === "paused"
                        ? "Paused in settings"
                        : data.worker.online ? "Worker online" : "Worker offline"}
                    />
                    <Metric
                      label="Your plan"
                      value={plan}
                      icon={<Zap size={18} />}
                      foot={`Expires ${new Date(sub.expires_at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}`}
                    />
                  </div>
                    <div className="overview-history"><ViewerChart key={sub.id+sub.channel} subscriptionId={sub.id} /></div>
                    </>
                  ) : (
                    <section className="panel setup-intro">
                      <img src="/assets/emotes/hype.png" width="72" alt=""/>
                      <h2>{data.user.trial_used ? "Choose your next plan" : "Connect your first Kick channel"}</h2>
                      <p>Channel statistics and session activity will appear here.</p>
                      <Link className="button secondary" to={data.user.trial_used?"/dashboard/billing":"/dashboard/viewers"+location.search}>
                        {data.user.trial_used?"Explore plans":"Set up channel"} <ArrowRight size={16}/>
                      </Link>
                    </section>
                  )}
                  <ActivityList events={data.events.slice(0, 5)} compact />
                </>
              )}
              {tab === "channel-checker" && <ChannelChecker data={data}/>}
              {tab === "viewers" && (
                <>
                  <div className="page-heading"><h1>Viewer engine</h1><Link to="/dashboard" className="button secondary">Overview</Link></div>
                  {sub ? (
                    <>
                  <ChannelCard slug={sub.channel} data={watch.profile} error={watch.error} subId={sub.id} refresh={refresh} />
                      <div className="dashboard-grid engine-layout">
                        <ViewerControls
                          key={sub.id}
                          sub={sub}
                          refresh={refresh}
                        />
                        <Monitor key={sub.channel} sub={sub} watch={watch} online={data.worker.online}/>
                      </div>
                    </>
                  ) : (
                    <TrialForm
                      used={Boolean(data.user.trial_used)}
                      refresh={refresh}
                    />
                  )}
                </>
              )}
              {tab === "activity" && <ActivityList events={data.events} />}
              {tab === "billing" && <Billing plans={plans} sub={sub} />}
              {tab === "support" && <Support />}
              {tab === "settings" && (
                <SettingsPage
                  user={data.user}
                  onUser={onUser}
                  refresh={refresh}
                />
              )}
              {tab === "admin" &&
                (data.user.is_admin ? <AdminPanel /> : (
                  <Notice error>Administrator access is required.</Notice>
                ))}
              {![
                "overview",
                "viewers",
                "channel-checker",
                "activity",
                "billing",
                "support",
                "settings",
                "admin",
              ].includes(tab) && (
                <Notice>
                  This page does not exist.{" "}
                  <Link to="/dashboard">Return to overview.</Link>
                </Notice>
              )}
              <footer className="dashboard-footer">
                <span>
                  © 2026 kickZILLA
                </span>
                <div>
                  <Link to="/terms">Terms & privacy</Link>
                  <Link to="/status">
                    System status <ArrowUpRight size={15} />
                  </Link>
                </div>
              </footer>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
function statusLabelShort(s: string) {
  return (
    (
      {
        running: "Connected",
        paused: "Paused",
        ramping: "Joining",
        waiting_for_live: "Offline",
        lookup_error: "Lookup error",
        connection_error: "Connection error",
        worker_offline: "Worker offline",
        expired: "Expired",
        capacity_limit: "Capacity limit",
        starting: "Starting",
      } as Record<string, string>
    )[s] || s
  );
}
function Metric({
  label,
  value,
  icon,
  foot,
  progress,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  foot: string;
  progress?: { current: number; target: number };
}) {
  return (
    <div className="metric">
      <div>
        <span>{label}</span>
        {icon}
      </div>
      <strong>{value}</strong>
      <small>{foot}</small>
      {progress && (
        <progress
          aria-label="Connected sessions toward target"
          value={Math.min(progress.current, progress.target)}
          max={progress.target}
        />
      )}
    </div>
  );
}
function PageTitle({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <div className="page-heading">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
    </div>
  );
}
function TrialForm({
  used,
  refresh,
}: {
  used: boolean;
  refresh: () => Promise<void>;
}) {
  const [search] = useSearchParams();
  const [channel, setChannel] = useState(search.get("channel") || ""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/subscriptions/trial", "POST", { channel });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="panel trial-panel" id="trial">
      <img className="trial-icon" src="/assets/emotes/hype.png" alt="" />
      <div>
        <span className="eyebrow">
          {used ? "YOUR NEXT CHAPTER" : "YOUR FIRST MONSTER"}
        </span>
        <h3>
          {used ? "Your trial has been used." : "Small egg. Big potential."}
        </h3>
        <p>
          {used
            ? "Explore the catalogue and contact support for a plan."
            : "20 viewer connections for 30 minutes from activation. Trial time continues while paused or offline."}
        </p>
      </div>
      {!used ? (
        <form onSubmit={submit}>
          <label className="sr-only" htmlFor="trial-channel">
            Kick channel name
          </label>
          <div className="channel-input">
            <span>kick.com/</span>
            <input
              id="trial-channel"
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
              placeholder="yourchannel"
              minLength={2}
              maxLength={25}
              pattern="[a-zA-Z0-9_][a-zA-Z0-9_-]{1,24}"
              required
            />
          </div>
          <ChannelPreview channel={channel} />
          <button className="button primary" disabled={busy}>
            {busy ? "Activating…" : "Activate free trial"}
            <ArrowRight size={16} />
          </button>
        </form>
      ) : (
        <Link to="/dashboard/billing" className="button primary">
          Explore plans <ArrowUpRight size={16} />
        </Link>
      )}
      {error && <Notice error>{error}</Notice>}
    </div>
  );
}
type Order = {
  id: string;
  plan: string;
  days: number;
  amount: number;
  status: string;
  channel: string;
};
type HistoryData = { enabled: boolean; test: boolean; orders: Order[] };
function Billing({
  plans,
  sub,
}: {
  plans: Plan[];
  sub?: DashboardData["subscriptions"][0];
}) {
  const [params, setParams] = useSearchParams();
  const [cart, setCart] = useState<HistoryData>();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [channel, setChannel] = useState(sub?.channel || "");
  const selected = plans.find((p) => p.id === params.get("plan"));
  const days = params.get("days") === "7" ? 7 : 30;
  const order = params.get("order");
  const pending = cart?.orders.find((o) => o.status === "pending");
  const result = cart?.orders.find((o) => o.id === order);
  async function load(id?: string, action = "check") {
    setError("");
    setBusy(true);
    try {
      setCart(
        await api<HistoryData>(
          id
            ? "/billing/orders/" + encodeURIComponent(id) + "/" + action
            : "/billing",
          id ? "POST" : "GET",
        ),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load(order || undefined);
  }, [order]);
  async function pay(planId: string, days: number, channel: string) {
    setBusy(true);
    setError("");
    try {
      const response = await api("/billing/checkout", "POST", {
        planId,
        days,
        channel,
      });
      window.location.assign(response.url);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
      api<HistoryData>("/billing")
        .then(setCart)
        .catch(() => {});
    }
  }
  return (
    <>
      <PageTitle
        eyebrow="PLANS & BILLING"
        title={selected ? "Your cart" : "Choose a plan"}
        description="One payment in USD. No automatic renewal."
      />
      {error && <Notice error>{error}</Notice>}
      {cart && !cart.enabled && (
        <Notice>
          Stripe checkout is not configured. You can review your cart before
          payment.
        </Notice>
      )}
      {cart?.test && <Notice>Stripe test mode · No real charges.</Notice>}
      {result?.status === "test_paid" && (
        <Notice>Test payment confirmed. No live plan activated.</Notice>
      )}
      {result?.status === "paid" && (
        <Notice>
          Payment confirmed. <Link to="/dashboard">Open your dashboard →</Link>
        </Notice>
      )}
      {result?.status === "cancelled" && <Notice>Order cancelled.</Notice>}
      {pending ? (
        <div className="panel form-stack">
          <h3>
            {params.has("cancel") ? "Checkout interrupted" : "Pending order"}
          </h3>
          <p>
            {pending.plan} · {pending.channel} · {pending.days} days · $
            {pending.amount / 100}
          </p>
          <button
            className="button primary"
            disabled={busy}
            onClick={() => pay(pending.plan, pending.days, pending.channel)}
          >
            Resume checkout
          </button>
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => load(pending.id)}
          >
            Check payment
          </button>
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => load(pending.id, "cancel")}
          >
            Cancel order
          </button>
        </div>
      ) : selected ? (
        <form
          className="panel form-stack"
          onSubmit={(e) => {
            e.preventDefault();
            void pay(selected.id, days, channel);
          }}
        >
          <div className="panel-title">
            <h2>
              {selected.icon} {selected.name}
            </h2>
            <button
              type="button"
              className="button secondary"
              onClick={() => setParams({})}
            >
              Remove
            </button>
          </div>
          <p>{selected.viewers} connections · 1 channel</p>
          <label>
            Channel
            <input
              required
              pattern="[a-zA-Z0-9_][a-zA-Z0-9_\-]{1,24}"
              placeholder="yourchannel"
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
            />
          </label>
          <ChannelPreview channel={channel} />
          <label>
            Duration
            <select
              value={days}
              onChange={(e) =>
                setParams({ plan: selected.id, days: e.target.value })
              }
            >
              <option value="7">7 days · ${selected.weekly}</option>
              <option value="30">30 days · ${selected.price}</option>
            </select>
          </label>
          <div className="service-row">
            <b>Total today</b>
            <h2>USD ${days === 7 ? selected.weekly : selected.price}</h2>
          </div>
          <p className="muted">
            The plan starts after payment and replaces any remaining free trial.
            Connections stay paused until you start them.
          </p>
          <button className="button primary" disabled={busy || !cart?.enabled}>
            {busy ? "Please wait…" : "Continue to Stripe →"}
          </button>
        </form>
      ) : (
        <PlanCards plans={plans} onChoose={(plan) => setParams({ plan })} />
      )}
      {cart && cart.orders.length > 0 && (
        <div className="panel">
          <h3>Order history</h3>
          {cart.orders.map((o) => (
            <div className="service-row" key={o.id}>
              <span>
                {o.plan} · {o.days} days · {o.channel}
              </span>
              <b>
                ${o.amount / 100} · {o.status}
              </b>
            </div>
          ))}
        </div>
      )}
      <Unavailable />
    </>
  );
}
function Support() {
  const [tickets, setTickets] = useState<any[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [search] = useSearchParams();
  useEffect(() => {
    api("/tickets")
      .then(setTickets)
      .catch((e) => setError(e.message));
  }, []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const form = e.currentTarget;
    const f = new FormData(form);
    try {
      const ticket = await api("/tickets", "POST", {
        subject: f.get("subject"),
        message: f.get("message"),
      });
      setTickets((t) => [ticket, ...t]);
      form.reset();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageTitle
        eyebrow="WE’RE IN YOUR CORNER"
        title="A little help?"
        description="Send the installation operator a question, report an issue or request a plan."
      />
      <div className="dashboard-grid">
        <div className="panel">
          <div className="panel-title">
            <h3>Open a support request</h3>
          </div>
          <form className="form-stack" onSubmit={submit}>
            <label>
              Subject
              <input
                name="subject"
                defaultValue={search.get("subject") || ""}
                placeholder="What can we help with?"
                required
                minLength={3}
                maxLength={120}
              />
            </label>
            <label>
              Message
              <textarea
                name="message"
                placeholder="Tell us what happened, or which plan you need…"
                rows={6}
                required
                minLength={10}
                maxLength={4000}
              />
            </label>
            {error && <Notice error>{error}</Notice>}
            <button className="button primary" disabled={busy}>
              {busy ? "Sending…" : "Send request"}
              <ArrowUpRight size={16} />
            </button>
            <p className="muted small-text">
              Requests are stored locally for the operator. Email notifications
              and automatic replies are not configured.
            </p>
          </form>
        </div>
        <div className="panel">
          <div className="panel-title">
            <h3>Your requests</h3>
            <span className="badge neutral">{tickets.length}</span>
          </div>
          {!tickets.length ? (
            <div className="chart-empty">
              <CircleHelp size={24} />
              <b>No requests yet.</b>
              <span>Your support history will appear here.</span>
            </div>
          ) : (
            tickets.map((t) => (
              <article className="ticket" key={t.id}>
                <div>
                  <b>{t.subject}</b>
                  <span className="badge neutral">{t.status}</span>
                </div>
                <p>{t.message}</p>
                <small>{new Date(t.created_at).toLocaleString()}</small>
              </article>
            ))
          )}
        </div>
      </div>
    </>
  );
}
function SettingsPage({
  user,
  onUser,
  refresh,
}: {
  user: User;
  onUser: (u: User) => void;
  refresh: () => Promise<void>;
}) {
  const [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  async function save(
    e: FormEvent<HTMLFormElement>,
    kind: "profile" | "password",
  ) {
    e.preventDefault();
    setError("");
    setMessage("");
    setBusy(true);
    const form = e.currentTarget;
    const f = new FormData(form);
    try {
      if (kind === "profile") {
        const u = await api<User>("/account", "PATCH", {
          displayName: f.get("name"),
        });
        onUser(u);
        await refresh();
        setMessage("Profile updated.");
      } else {
        await api("/account/password", "POST", {
          currentPassword: f.get("current"),
          newPassword: f.get("new"),
        });
        form.reset();
        setMessage("Password updated. Other sessions have been signed out.");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageTitle
        eyebrow="MAKE YOURSELF AT HOME"
        title="Your workspace."
        description="Manage your profile and account security."
      />
      {error && <Notice error>{error}</Notice>}
      {message && <Notice>{message}</Notice>}
      <div className="dashboard-grid">
        <div className="panel">
          <div className="panel-title">
            <h3>Profile</h3>
          </div>
          <form className="form-stack" onSubmit={(e) => save(e, "profile")}>
            <label>
              Display name
              <input
                name="name"
                defaultValue={user.display_name}
                minLength={2}
                maxLength={40}
                required
              />
            </label>
            <label>
              Email address
              <input value={user.email} disabled />
            </label>
            <button className="button primary" disabled={busy}>
              Save profile
            </button>
          </form>
        </div>
        <div className="panel">
          <div className="panel-title">
            <h3>Change password</h3>
          </div>
          <form className="form-stack" onSubmit={(e) => save(e, "password")}>
            <label>
              Current password
              <input
                name="current"
                type="password"
                autoComplete="current-password"
                maxLength={128}
                required
              />
            </label>
            <label>
              New password
              <input
                name="new"
                type="password"
                autoComplete="new-password"
                placeholder="At least 12 characters"
                minLength={12}
                maxLength={128}
                required
              />
            </label>
            <button className="button secondary" disabled={busy}>
              Update password
            </button>
          </form>
        </div>
      </div>
    </>
  );
}

function ChannelSearch() {
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const slug = channelName(query);
  useEffect(()=>setShown(false),[location.key]);
  return <div className="kick-search" onBlur={e=>{
    if (!e.currentTarget.contains(e.relatedTarget)) setShown(false);
  }} onKeyDown={e=>{
    if (e.key === "Enter" && e.target === input.current && slug) {
      navigate(checkerLink(slug));
      input.current.blur();
    }
    if (e.key === "Escape" && shown && query) {
      e.preventDefault();
      input.current?.focus();
      setShown(false);
    }
  }}>
    <Search size={16} aria-hidden="true"/>
    <input ref={input} type="search" aria-label="Search Kick by channel name" placeholder="Find channel"
      spellCheck={false} autoComplete="off" autoCapitalize="none"
      maxLength={256} value={query} onFocus={()=>setShown(true)} onClick={()=>setShown(true)}
      onChange={e=>{setQuery(e.target.value); setShown(true)}}/>
    {query && <button type="button" className="kick-clear" aria-label="Clear search"
      onClick={()=>{setQuery(""); input.current?.focus()}}><X size={16}/></button>}
    {shown && query.trim() && <div className="kick-result" tabIndex={-1}>
      {/^[a-z0-9_][a-z0-9_-]{1,24}$/.test(slug)
        ? <ChannelResult key={slug} slug={slug}/>
        : slug ? <Link to={checkerLink(slug)}>Check @{slug} →</Link>
        : <div role="status">Enter a channel name or Kick profile link.</div>}
    </div>}
  </div>;
}
