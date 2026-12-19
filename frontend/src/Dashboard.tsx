import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  Link,
  NavLink,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import {
  Activity,
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  CircleHelp,
  CreditCard,
  ExternalLink,
  Eye,
  LayoutDashboard,
  LogOut,
  Menu,
  Radio,
  Settings,
  Terminal,
  X,
  Zap,
} from "lucide-react";
import { api, DashboardData, Event, Plan, Sample, User } from "./api";
import {
  Brand,
  Notice,
  PlanCards,
  StatusBadge,
  Unavailable,
  ViewerChart,
  ViewerControls,
} from "./components";
const navItems = [
  ["/dashboard", "Overview", LayoutDashboard],
  ["/dashboard/viewers", "Viewer engine", Eye],
  ["/dashboard/activity", "Activity log", Activity],
  ["/dashboard/billing", "Plans & billing", CreditCard],
  ["/dashboard/support", "Support", CircleHelp],
  ["/dashboard/settings", "Settings", Settings],
] as const;
function time(value: string) {
  return new Date(value).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}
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
    [samples, setSamples] = useState<Sample[]>([]),
    [mobile, setMobile] = useState(false);
  const location = useLocation();
  const tab = location.pathname.split("/")[2] || "overview";
  const refresh = useCallback(async () => {
    try {
      const d = await api<DashboardData>("/dashboard");
      setData(d);
      setError("");
      if (d.subscriptions[0])
        setSamples(
          await api<Sample[]>(
            "/subscriptions/" + d.subscriptions[0].id + "/samples",
          ),
        );
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    void refresh();
    const t = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 5000);
    return () => clearInterval(t);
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
  const plan =
    sub?.plan_id === "trial"
      ? "Free trial"
      : plans.find((p) => p.id === sub?.plan_id)?.name || "No plan yet";
  return (
    <div className="dashboard-shell">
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
          {navItems.slice(0, 3).map(([to, label, Icon]) => (
            <NavLink end={to === "/dashboard"} key={to} to={to}>
              <Icon size={18} />
              {label}
              {label === "Viewer engine" && <span className="nav-live" />}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-modules">
          <div>
            <span>💬</span>Chat bot <small>SOON</small>
          </div>
          <div>
            <span>↗</span>Follow bot <small>SOON</small>
          </div>
        </div>
        <span className="nav-label">YOUR WORKSPACE</span>
        <nav>
          {navItems.slice(3).map(([to, label, Icon]) => (
            <NavLink key={to} to={to}>
              <Icon size={18} />
              {label}
            </NavLink>
          ))}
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
                {navItems.find(([p]) => p === location.pathname)?.[1] ||
                  "Overview"}
              </b>
            </span>
          </div>
          <div>
            <Link to="/status" className="header-status">
              <span
                className={
                  "status-dot " + (data?.worker.online ? "online" : "")
                }
              />
              {data?.worker.online ? "Engine online" : "Checking engine"}
            </Link>
            <span className="header-divider" />
            <span className="initial small">
              {user.display_name.slice(0, 1).toUpperCase()}
            </span>
          </div>
        </header>
        <main className="dashboard-main">
          {error && <Notice error>{error}</Notice>}
          {!data ? (
            <div className="loading">Waking the control room…</div>
          ) : (
            <>
              {tab === "overview" && (
                <>
                  <div className="page-heading">
                    <div>
                      <span className="eyebrow">YOUR CITY. YOUR RULES.</span>
                      <h1>
                        Welcome back, {data.user.display_name.split(" ")[0]}.{" "}
                        <span className="wave">✳</span>
                      </h1>
                      <p>
                        Let’s make some noise. Here’s your stream at a glance.
                      </p>
                    </div>
                    <span className="date-label">
                      {new Date().toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </span>
                  </div>
                  <div className="dashboard-hero">
                    <div>
                      <span className="badge green">
                        <Zap size={12} />{" "}
                        {sub ? "YOUR MONSTER IS HERE" : "READY WHEN YOU ARE"}
                      </span>
                      <h2>
                        {sub
                          ? "A little chaos."
                          : "Your stream is a quiet city."}
                        <br />
                        <em>
                          {sub ? "A lot of control." : "Release the kaiju."}
                        </em>
                      </h2>
                      <p>
                        {sub
                          ? "Keep an eye on your crowd. Fine-tune the engine. Make the stream yours."
                          : "Start with 20 viewer connections for 30 minutes. No card. No Kick password."}
                      </p>
                      <a
                        href={sub ? "#viewer-controls" : "#trial"}
                        className="button primary"
                      >
                        {sub ? "Open viewer controls" : "Hatch your free trial"}
                        <ArrowUpRight size={17} />
                      </a>
                    </div>
                    <div className="hero-stamp">
                      <img
                        src="/assets/avatars/rex.png"
                        alt="kickZILLA mascot"
                      />
                      <span>ATOMIC VIEWERS</span>
                    </div>
                  </div>
                  <div className="stats-grid">
                    <Metric
                      label="Connected sessions"
                      value={String(sub?.active_viewers || 0)}
                      icon={<Eye size={18} />}
                      foot={
                        sub
                          ? `Target: ${sub.target_viewers} connections`
                          : "Waiting for your first stream"
                      }
                    />
                    <Metric
                      label="Channel viewers"
                      value={
                        sub?.observed_viewers == null
                          ? "—"
                          : String(sub.observed_viewers)
                      }
                      icon={<Radio size={18} />}
                      foot="Reported by the provider"
                    />
                    <Metric
                      label="Your plan"
                      value={plan}
                      icon={<Zap size={18} />}
                      foot={
                        sub
                          ? "Up to " + sub.viewer_limit + " viewer connections"
                          : "Your free trial is ready"
                      }
                    />
                    <Metric
                      label="Engine status"
                      value={sub ? statusLabelShort(sub.status) : "Standing by"}
                      icon={<Activity size={18} />}
                      foot={
                        sub
                          ? `Expires ${new Date(sub.expires_at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}`
                          : "Start when you’re ready"
                      }
                    />
                  </div>
                  {sub ? (
                    <div className="dashboard-grid" id="viewer-controls">
                      <div className="panel">
                        <div className="panel-title">
                          <div>
                            <span className="eyebrow">THE BIG PICTURE</span>
                            <h3>Viewer activity</h3>
                          </div>
                          <span className="badge neutral">Last 24 hours</span>
                        </div>
                        <ViewerChart samples={samples} />
                        <div className="chart-caption">
                          <span className="status-dot online" /> Actual session
                          metrics · Updated every 5 seconds
                        </div>
                      </div>
                      <ViewerControls
                        key={sub.id}
                        sub={sub}
                        refresh={refresh}
                      />
                    </div>
                  ) : (
                    <TrialForm
                      used={Boolean(data.user.trial_used)}
                      refresh={refresh}
                    />
                  )}
                  <Unavailable />
                  <ActivityList events={data.events.slice(0, 5)} compact />
                </>
              )}
              {tab === "viewers" && (
                <>
                  <PageTitle
                    eyebrow="ATOMIC VIEWERS"
                    title="The engine room."
                    description="Control your channel and connection target. The worker applies changes within a few seconds."
                  />
                  {sub ? (
                    <>
                      <div className="dashboard-grid">
                        <ViewerControls
                          key={sub.id}
                          sub={sub}
                          refresh={refresh}
                        />
                        <div className="panel">
                          <div className="panel-title">
                            <h3>Connection activity</h3>
                            <StatusBadge status={sub.status} />
                          </div>
                          <ViewerChart samples={samples} />
                          <p className="muted">
                            A connected socket is not a guaranteed counted
                            viewer. Reported channel viewers are shown
                            separately.
                          </p>
                        </div>
                      </div>
                    </>
                  ) : (
                    <TrialForm
                      used={Boolean(data.user.trial_used)}
                      refresh={refresh}
                    />
                  )}
                  <Unavailable />
                </>
              )}
              {tab === "activity" && (
                <>
                  <PageTitle
                    eyebrow="EVERY STOMP, RECORDED"
                    title="Activity log."
                    description="Engine events, configuration changes and provider errors."
                  />
                  <ActivityList events={data.events} />
                </>
              )}
              {tab === "billing" && (
                <Billing plans={plans} plan={plan} sub={sub} />
              )}
              {tab === "support" && <Support />}
              {tab === "settings" && (
                <SettingsPage
                  user={data.user}
                  onUser={onUser}
                  refresh={refresh}
                />
              )}
              {![
                "overview",
                "viewers",
                "activity",
                "billing",
                "support",
                "settings",
              ].includes(tab) && (
                <Notice>
                  This page does not exist.{" "}
                  <Link to="/dashboard">Return to overview.</Link>
                </Notice>
              )}
              <footer className="dashboard-footer">
                <span>
                  © 2026 kickZILLA <span className="dot-separator">·</span> A
                  little chaos. A lot of control.
                </span>
                <div>
                  <Link to="/terms">Terms & privacy</Link>
                  <Link to="/status">
                    System status <ArrowUpRight size={12} />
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
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  foot: string;
}) {
  return (
    <div className="metric">
      <div>
        <span>{label}</span>
        {icon}
      </div>
      <strong>{value}</strong>
      <small>{foot}</small>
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
      <div className="trial-icon">🥚</div>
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
function ActivityList({
  events,
  compact = false,
}: {
  events: Event[];
  compact?: boolean;
}) {
  const [filter, setFilter] = useState("all");
  const filtered =
    filter === "all" ? events : events.filter((e) => e.level === "error");
  function download() {
    const blob = new Blob([JSON.stringify(events, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "kickzilla-activity.json";
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <div className="panel activity-panel">
      <div className="panel-title">
        <div>
          <h3>{compact ? "Recent activity" : "Engine events"}</h3>
          <p>
            {compact
              ? "The latest from your control room."
              : "The latest 50 events for your account."}
          </p>
        </div>
        {compact ? (
          <Link to="/dashboard/activity" className="text-link">
            View all <ArrowUpRight size={14} />
          </Link>
        ) : (
          <div className="activity-actions">
            <select
              aria-label="Filter events"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="all">All events</option>
              <option value="error">Errors</option>
            </select>
            <button
              className="button secondary small-button"
              onClick={download}
            >
              <ArrowDownToLine size={14} />
              Export
            </button>
          </div>
        )}
      </div>
      {!filtered.length ? (
        <div className="empty-activity">
          <Terminal size={20} />
          <span>No events yet. Your engine activity will appear here.</span>
        </div>
      ) : (
        <div className="event-list">
          {filtered.map((e) => (
            <div key={e.id} className="event-row">
              <span className={"event-symbol " + e.level}>
                {e.level === "error" ? "!" : "✓"}
              </span>
              <div>
                <b>{e.message}</b>
                <span>kick.com/{e.channel}</span>
              </div>
              <time title={new Date(e.created_at).toLocaleString()}>
                {time(e.created_at)}
              </time>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
function Billing({
  plans,
  plan,
  sub,
}: {
  plans: Plan[];
  plan: string;
  sub?: DashboardData["subscriptions"][0];
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [search] = useSearchParams();
  const navigate = useNavigate();
  async function choose(id: string) {
    setBusy(true);
    setError("");
    try {
      await api("/billing/checkout", "POST", { planId: id });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageTitle
        eyebrow="FEED YOUR MONSTER"
        title="More room to roar."
        description="Viewer-only plans. Monthly catalogue prices in USD."
      />
      <div className="panel current-plan">
        <div>
          <span className="eyebrow">CURRENT PLAN</span>
          <h3>{plan}</h3>
          <p>
            {sub
              ? "Expires " + new Date(sub.expires_at).toLocaleString()
              : "No active subscription"}
          </p>
        </div>
        {sub && <StatusBadge status={sub.status} />}
        <Link
          className="button secondary"
          to="/dashboard/support?subject=Plan%20request"
        >
          Request a plan <ArrowUpRight size={16} />
        </Link>
      </div>
      <PlanCards
        plans={plans}
        onChoose={(id) => {
          if (!busy) void choose(id);
        }}
      />
      {error && <Notice error>{error}</Notice>}
      <Notice>
        Payments are not configured. Choosing a plan will not charge you or
        activate a paid subscription.{" "}
        <button
          className="inline-link"
          onClick={() =>
            navigate(
              "/dashboard/support?subject=" +
                encodeURIComponent(
                  "Plan request: " + (search.get("plan") || "Mega Kaiju"),
                ),
            )
          }
        >
          Send a plan request →
        </button>
      </Notice>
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
