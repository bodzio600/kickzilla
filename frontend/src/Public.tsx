import { FormEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  Eye,
  ShieldCheck,
} from "lucide-react";
import landingHtml from "./content/landing.html?raw";
import landingCss from "./content/landing.css?raw";
import { api, Plan, User } from "./api";
import { Brand, Notice, PlanCards } from "./components";
export function Landing({ plans, user }: { plans: Plan[]; user: User | null }) {
  const container = useRef<HTMLDivElement>(null),
    [portal, setPortal] = useState<Element | null>(null);
  const navigate = useNavigate();
  useEffect(() => {
    setPortal(container.current?.querySelector("#pricing-root") || null);
  }, []);
  function submit(e: FormEvent) {
    e.preventDefault();
    const input = (e.target as HTMLFormElement).querySelector(
      "input:not([type=checkbox])",
    ) as HTMLInputElement | null;
    navigate(
      (user ? "/dashboard" : "/register") +
        "?channel=" +
        encodeURIComponent(input?.value || ""),
    );
  }
  return (
    <div className="landing" onSubmit={submit}>
      <style>{landingCss}</style>
      <div ref={container} dangerouslySetInnerHTML={{ __html: landingHtml }} />
      {portal &&
        createPortal(
          <div className="pricing-island">
            <div className="section-heading">
              <span className="eyebrow">FEED YOUR MONSTER</span>
              <h2>
                A small start.
                <br />
                <em>A monster of a future.</em>
              </h2>
              <p>Viewer-only plans. Simple monthly pricing.</p>
            </div>
            <PlanCards
              plans={plans}
              onChoose={(id) =>
                navigate(
                  user
                    ? "/dashboard/billing?plan=" + id
                    : "/register?plan=" + id,
                )
              }
            />
            <p className="pricing-note">
              Payments are not configured. Start with a free trial or request a
              plan through support.
              <br />
              Chat bot and follow bot are currently unavailable.
            </p>
          </div>,
          portal,
        )}
    </div>
  );
}
export function PublicHeader() {
  return (
    <header className="public-nav">
      <Brand />
      <nav>
        <Link to="/#arsenal">Features</Link>
        <Link to="/pricing">Pricing</Link>
        <Link to="/status">Status</Link>
      </nav>
      <Link to="/dashboard" className="button secondary">
        Control room <ArrowUpRight size={15} />
      </Link>
    </header>
  );
}
export function Pricing({ plans, user }: { plans: Plan[]; user: User | null }) {
  const navigate = useNavigate();
  return (
    <div className="public-page">
      <PublicHeader />
      <div className="public-main">
        <div className="section-heading">
          <span className="eyebrow">SMALL EGG. BIG AMBITIONS.</span>
          <h1>
            Feed your <em>monster.</em>
          </h1>
          <p>
            Choose your crowd. Keep the controls.
            <br />
            All prices in USD, per month.
          </p>
        </div>
        <PlanCards
          plans={plans}
          onChoose={(id) =>
            navigate(
              user ? "/dashboard/billing?plan=" + id : "/register?plan=" + id,
            )
          }
        />
        <Notice>
          Payments are not configured in this installation. No payment is taken.
          Chat bot and follow bot are currently unavailable.
        </Notice>
        <div className="trial-band">
          <div>
            <h3>Let it stretch its legs first.</h3>
            <p>20 viewer connections · 30 minutes · No card</p>
          </div>
          <Link
            className="button primary"
            to={user ? "/dashboard" : "/register"}
          >
            Try it free <ArrowUpRight size={17} />
          </Link>
        </div>
      </div>
    </div>
  );
}
export function Auth({
  mode,
  onLogin,
}: {
  mode: "login" | "register";
  onLogin: (u: User) => void;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const register = mode === "register";
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setBusy(true);
    const f = new FormData(e.currentTarget);
    try {
      const u = await api<User>("/auth/" + mode, "POST", {
        email: f.get("email"),
        password: f.get("password"),
        ...(register ? { displayName: f.get("name") } : {}),
      });
      onLogin(u);
      navigate(
        search.get("plan")
          ? "/dashboard/billing?plan=" + search.get("plan")
          : "/dashboard" +
              (search.get("channel")
                ? "?channel=" + encodeURIComponent(search.get("channel")!)
                : ""),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-page">
      <div className="auth-art">
        <Brand />
        <div className="auth-story">
          <span className="eyebrow">THE CITY IS WAITING</span>
          <h1>
            Your stream.
            <br />
            Your crowd.
            <br />
            <em>Your monster.</em>
          </h1>
          <p>A control room for your next chapter.</p>
          <div className="auth-trust">
            <ShieldCheck size={18} /> No Kick password. No stream key.
          </div>
        </div>
        <p className="auth-art-foot">kickZILLA / ATOMIC VIEWERS</p>
      </div>
      <div className="auth-side">
        <Link to="/" className="back-link">
          <ArrowLeft size={16} /> Back to the city
        </Link>
        <div className="auth-form">
          <img
            src="/assets/avatars/rex.png"
            className="auth-avatar"
            alt="Green kaiju mascot"
          />
          <span className="eyebrow">
            {register ? "A NEW MONSTER AWAKENS" : "WELCOME BACK, MONSTER"}
          </span>
          <h2>{register ? "Hatch your account." : "Back to the controls."}</h2>
          <p>
            {register
              ? "Your free viewer trial is a few clicks away."
              : "Sign in to your kickZILLA control room."}
          </p>
          <form className="form-stack" onSubmit={submit}>
            {register && (
              <label>
                Your name
                <input
                  name="name"
                  placeholder="How should we call you?"
                  autoComplete="name"
                  minLength={2}
                  maxLength={40}
                  required
                />
              </label>
            )}
            <label>
              Email address
              <input
                name="email"
                type="email"
                placeholder="you@example.com"
                autoComplete="email"
                required
                maxLength={254}
              />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                placeholder={
                  register ? "At least 12 characters" : "Enter your password"
                }
                autoComplete={register ? "new-password" : "current-password"}
                minLength={register ? 12 : 1}
                maxLength={128}
                required
              />
            </label>
            {error && <Notice error>{error}</Notice>}
            <button className="button primary full" disabled={busy}>
              {busy ? "Please wait…" : register ? "Create account" : "Sign in"}
              <ArrowUpRight size={18} />
            </button>
          </form>
          {register && (
            <p className="fine-print">
              By creating an account, you agree to our{" "}
              <Link to="/terms">terms & privacy notice</Link>.
            </p>
          )}
          <p className="auth-switch">
            {register ? "Already hatched?" : "New to the city?"}{" "}
            <Link
              to={
                (register ? "/login" : "/register") +
                (search.toString() ? "?" + search.toString() : "")
              }
            >
              {register ? "Sign in" : "Create an account"} →
            </Link>
          </p>
          <div className="auth-module-note">
            <Eye size={16} /> Viewer trial available · Chat & follow bots
            unavailable
          </div>
        </div>
      </div>
    </div>
  );
}
export function SystemStatus() {
  const [data, setData] = useState<any>(),
    [error, setError] = useState("");
  useEffect(() => {
    const refresh = () =>
      api("/status")
        .then(setData)
        .catch((e) => setError(e.message));
    void refresh();
    const t = setInterval(refresh, 15000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="public-page">
      <PublicHeader />
      <div className="public-main status-main">
        <div className="section-heading">
          <span className="eyebrow">BEHIND THE MONSTER</span>
          <h1>
            System <em>status.</em>
          </h1>
          <p>Live health from this installation. Updated every 15 seconds.</p>
        </div>
        {error && <Notice error>{error}</Notice>}
        <div className="panel">
          {[
            ["Dashboard & API", data?.api === "operational"],
            ["PostgreSQL database", data?.database === "operational"],
            ["Rust viewer worker", data?.worker?.online],
          ].map(([name, ok]) => (
            <div className="service-row" key={String(name)}>
              <span>
                <CheckCircle2 size={18} />
                {name}
              </span>
              <span className={"badge " + (ok ? "green" : "amber")}>
                {data ? (ok ? "Operational" : "Offline") : "Checking…"}
              </span>
            </div>
          ))}
          {["Chat bot", "Follow bot"].map((name) => (
            <div className="service-row" key={name}>
              <span>{name}</span>
              <span className="badge neutral">Currently unavailable</span>
            </div>
          ))}
        </div>
        <p className="muted">
          A healthy worker does not guarantee provider access. Individual
          channel and connection errors are shown in your dashboard.
        </p>
      </div>
    </div>
  );
}
export function Terms() {
  return (
    <div className="public-page">
      <PublicHeader />
      <article className="public-main legal">
        <span className="eyebrow">TERMS & PRIVACY / LOCAL INSTALLATION</span>
        <h1>The small print.</h1>
        <h2>Service availability</h2>
        <p>
          This installation provides viewer connection controls. Chat bot and
          follow bot are unavailable. Paid checkout is disabled. Plan prices are
          catalogue prices; no payment is taken.
        </p>
        <h2>Trial and usage</h2>
        <p>
          One free trial per account provides a maximum of 20 connections for 30
          minutes from activation. Trial time continues while paused or offline.
          Provider restrictions and API changes can prevent service. Connection
          counts do not guarantee counted viewers, growth, ranking or account
          safety. Artificial engagement may violate platform rules.
        </p>
        <h2>Your data</h2>
        <p>
          Account email, display name, a salted password hash, sessions, channel
          configuration, connection metrics and support requests are stored in
          the local PostgreSQL database. The application uses an essential
          HTTP-only session cookie and no third-party analytics. Runtime events
          and metrics are retained for 30 days. Backups can retain older data
          until the operator removes them.
        </p>
        <h2>Account access and support</h2>
        <p>
          Only enter your public channel name. Never enter your Kick password or
          stream key. Contact the installation operator using the support
          section for account assistance, data export or deletion. Password
          reset by email and automated ticket replies are not configured.
        </p>
        <h2>Before public deployment</h2>
        <p>
          The operator must provide their business identity, contact details,
          applicable legal terms and a privacy notice before offering this
          service publicly.
        </p>
      </article>
    </div>
  );
}
