import { useEffect, memo, useState } from "react";

import { Link, useNavigate } from "react-router-dom";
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
// The reference animations own their DOM until a full-page link leaves the landing page.
export const Landing = memo(function Landing() {
  useEffect(() => {
    if (document.getElementById("landing-effects")) return;
    const script = document.createElement("script");
    script.id = "landing-effects";
    script.src = "/landing.js";
    document.body.appendChild(script);
  }, []);
  return (
    <div className="landing">
      <style>{landingCss}</style>
      <div dangerouslySetInnerHTML={{ __html: landingHtml }} />
    </div>
  );
});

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
            Choose 7 or 30 days in your cart. Prices in USD.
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
          Stripe subscriptions renew every 7 or 30 days until cancelled. Chat bot and follow
          bot are currently unavailable.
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
export function SystemStatus() {
  const [data, setData] = useState<any>(),
    [error, setError] = useState("");
  useEffect(() => {
    const refresh = () =>
      api("/status")
        .then((d) => { setData(d); setError(""); })
        .catch((e) => { setData({}); setError(e.message); });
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
          follow bot are unavailable. Plans renew every 7 or 30 days until you turn off automatic renewal in Billing.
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
          Account email, display name, a salted password hash if set, sessions, channel
          configuration, connection metrics and support requests are stored in
          the local PostgreSQL database. The application uses an essential
          HTTP-only session cookie and no third-party analytics. If you choose
          Google sign-in, we use a temporary cookie for up to ten minutes and
          receive your Google account identifier, verified email and profile
          name. We store the identifier to recognize your account on future
          visits. Runtime events
          and metrics are retained for 30 days. Backups can retain older data
          until the operator removes them.
        </p>
        <h2>Account access and support</h2>
        <p>
          Only enter your public channel name. Never enter your Kick password or
          stream key. Contact the installation operator using the support
          section for account assistance, data export or deletion. Your email
          address is used to confirm your account and reset your password.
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
