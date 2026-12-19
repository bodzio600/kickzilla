import { FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  Check,
  Eye,
  MessageSquare,
  UserPlus,
} from "lucide-react";
import { api, Plan, Sample, Subscription } from "./api";
export const money = (n: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(n);
export function Brand() {
  return (
    <Link className="brand" to="/" aria-label="kickZILLA home">
      <span className="brand-mark">
        Z<span>▲▲▲</span>
      </span>
      <span>
        kick<b>ZILLA</b>
      </span>
    </Link>
  );
}
export function Notice({
  error,
  children,
}: {
  error?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={"notice " + (error ? "error" : "")}
      role={error ? "alert" : "status"}
    >
      {children}
    </div>
  );
}
export function Unavailable() {
  return (
    <div className="module-grid">
      <div className="module-off">
        <MessageSquare size={20} />
        <div>
          <b>Roar Chat</b>
          <span>Chat bot is currently unavailable.</span>
        </div>
        <span className="badge neutral">Unavailable</span>
      </div>
      <div className="module-off">
        <UserPlus size={20} />
        <div>
          <b>Swarm Follows</b>
          <span>Follow bot is currently unavailable.</span>
        </div>
        <span className="badge neutral">Unavailable</span>
      </div>
    </div>
  );
}
export function PlanCards({
  plans,
  onChoose,
}: {
  plans: Plan[];
  onChoose: (id: string) => void;
}) {
  return (
    <div className="kz-pricing">
      {plans.map((p) => (
        <article
          key={p.id}
          className={"price-card " + (p.id === "mega" ? "featured" : "")}
        >
          {p.id === "mega" && <div className="popular">THE CROWD FAVORITE</div>}
          <div className="plan-emoji">{p.icon}</div>
          <h3>{p.name}</h3>
          <p>{p.description}</p>
          <div className="price">
            {money(p.price)}
            <span>/ 30 days · ${p.weekly} per week</span>
          </div>
          <div className="price-allocation">
            <span>
              <Eye size={16} /> Viewer connections
            </span>
            <strong>{p.viewers}</strong>
          </div>
          <ul>
            <li>
              <Check size={15} /> Live target controls
            </li>
            <li>
              <Check size={15} /> Start delay & gradual ramp
            </li>
            <li>
              <Check size={15} /> Auto-detect stream status
            </li>
            <li>
              <Check size={15} /> Connection history & logs
            </li>
          </ul>
          <button
            className={p.id === "mega" ? "button primary" : "button secondary"}
            onClick={() => onChoose(p.id)}
          >
            Choose {p.name}
            <ArrowUpRight size={16} />
          </button>
          <small>Chat & follow bots unavailable</small>
        </article>
      ))}
    </div>
  );
}
export const statusLabel = (s: string) =>
  ({
    paused: "Paused",
    running: "Connected",
    ramping: "Viewers joining",
    starting: "Starting",
    waiting_for_live: "Waiting for live",
    lookup_error: "Channel lookup error",
    connection_error: "Connection error",
    worker_offline: "Worker offline",
    expired: "Expired",
    capacity_limit: "Capacity reached",
  })[s] || s;
export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={
        "badge " +
        (status === "running"
          ? "green"
          : [
                "lookup_error",
                "connection_error",
                "worker_offline",
                "capacity_limit",
              ].includes(status)
            ? "amber"
            : "neutral")
      }
    >
      <i />
      {statusLabel(status)}
    </span>
  );
}
export function ViewerChart({ samples }: { samples: Sample[] }) {
  // Dual axis: the left scale is the worker's own connections (tens), the
  // right scale is the channel's real viewer count from the Kick API
  // (thousands). Two magnitudes this far apart can't share one axis without
  // flattening the connection line, so each series is drawn against its own.
  const connectionsPeak = Math.max(
    10,
    ...samples.map((s) => s.active_viewers || 0),
  );
  const viewersPeak = Math.max(
    1,
    ...samples.map((s) => s.observed_viewers || 0),
  );
  const left = 34,
    right = 662,
    top = 35,
    bottom = 180;
  const x = (i: number) =>
    left + (i * (right - left)) / Math.max(1, samples.length - 1);
  const y = (value: number, max: number) =>
    bottom - (Math.min(Math.max(value, 0), max) / max) * (bottom - top);
  // Nulls are skipped, not drawn as 0 — otherwise the line dives to the
  // baseline between samples that simply had no reading.
  const line = (values: (number | null)[], max: number) =>
    values
      .map((v, i) => (v == null ? null : `${x(i)},${y(v, max)}`))
      .filter((p): p is string => p !== null)
      .join(" ");
  const connectionsLine = line(
    samples.map((s) => s.active_viewers || 0),
    connectionsPeak,
  );
  const viewersLine = line(
    samples.map((s) => s.observed_viewers),
    viewersPeak,
  );
  // Session summary: how many viewers we added (worker connections), how many
  // the channel had organically (Kick total minus ours) and the Kick total.
  const added = samples.map((s) => s.active_viewers || 0);
  const total = samples.map((s) => s.observed_viewers);
  const organic = samples.map((s) =>
    s.observed_viewers == null
      ? null
      : Math.max(0, s.observed_viewers - (s.active_viewers || 0)),
  );
  const peak = (values: (number | null)[]) =>
    Math.max(0, ...values.filter((v): v is number => v != null));
  const avg = (values: (number | null)[]) => {
    const seen = values.filter((v): v is number => v != null);
    return seen.length
      ? Math.round(seen.reduce((a, b) => a + b, 0) / seen.length)
      : 0;
  };
  const summary = [
    { label: "Added (ours)", values: added, tone: "added" },
    { label: "Organic (Kick)", values: organic, tone: "organic" },
    { label: "Total on Kick", values: total, tone: "total" },
  ];
  return (
    <div className="chart">
      <div className="chart-legend">
        <span>
          <i />
          Worker connections
        </span>
        <span className="observed">
          <i />
          Real viewers (Kick API)
        </span>
      </div>
      {samples.length < 2 ? (
        <div className="chart-empty">
          <Eye size={28} />
          <b>Your stream, in numbers.</b>
          <span>Start the viewer engine to collect real connection data.</span>
        </div>
      ) : (
        <>
          <div className="chart-summary">
            {summary.map(({ label, values, tone }) => (
              <div key={label} className={`chart-stat ${tone}`}>
                <span>{label}</span>
                <strong>{peak(values)}</strong>
                <small>peak · {avg(values)} avg</small>
              </div>
            ))}
          </div>
          <svg
            viewBox="0 0 720 210"
            role="img"
            aria-label="Worker connections and real channel viewers over time"
          >
            <defs>
              <linearGradient id="chartFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#53fc18" stopOpacity=".25" />
                <stop offset="1" stopColor="#53fc18" stopOpacity="0" />
              </linearGradient>
            </defs>
            {[0, 1, 2, 3].map((n) => (
              <g key={n}>
                <line
                  x1={left}
                  x2={right}
                  y1={top + n * 48}
                  y2={top + n * 48}
                  stroke="#263027"
                  strokeDasharray="3 5"
                />
                <text
                  x={left - 6}
                  y={39 + n * 48}
                  textAnchor="end"
                  fill="#9df17b"
                  fontSize="11"
                >
                  {Math.round(connectionsPeak * (1 - n / 3))}
                </text>
                <text
                  x={right + 8}
                  y={39 + n * 48}
                  fill="#8c9fa7"
                  fontSize="11"
                >
                  {Math.round(viewersPeak * (1 - n / 3))}
                </text>
              </g>
            ))}
            <polygon
              points={`${left},${bottom} ${connectionsLine} ${right},${bottom}`}
              fill="url(#chartFill)"
            />
            <polyline
              points={connectionsLine}
              fill="none"
              stroke="#53fc18"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            {viewersLine && (
              <polyline
                points={viewersLine}
                fill="none"
                stroke="#8c9fa7"
                strokeWidth="2"
                strokeDasharray="5 5"
              />
            )}
          </svg>
          <div className="chart-times">
            <span>
              {new Date(samples[0].created_at).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
            <span>
              {new Date(
                samples[samples.length - 1].created_at,
              ).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            </span>
          </div>
        </>
      )}
    </div>
  );
}
export function ViewerControls({
  sub,
  refresh,
}: {
  sub: Subscription;
  refresh: () => Promise<void>;
}) {
  const [channel, setChannel] = useState(sub.channel),
    [target, setTarget] = useState(sub.target_viewers),
    [delay, setDelay] = useState(sub.start_delay_seconds),
    [ramp, setRamp] = useState(sub.ramp_seconds),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  const expired = new Date(sub.expires_at) < new Date();
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      await api("/subscriptions/" + sub.id, "PATCH", {
        channel,
        targetViewers: target,
        startDelaySeconds: delay,
        rampSeconds: ramp,
      });
      await refresh();
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function toggle() {
    setBusy(true);
    setError("");
    try {
      await api("/subscriptions/" + sub.id, "PATCH", {
        desiredState: sub.desired_state === "running" ? "paused" : "running",
      });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="panel control-panel">
      <div className="panel-heading">
        <div className="icon-box">
          <Eye size={18} />
        </div>
        <div>
          <h3>Atomic Viewers</h3>
          <p>Your crowd. Your settings.</p>
        </div>
        <StatusBadge status={sub.status} />
      </div>
      <form onSubmit={save} className="form-stack">
        <label>
          Kick channel
          <div className="channel-input">
            <span>kick.com/</span>
            <input
              aria-label="Kick channel"
              required
              pattern="[a-zA-Z0-9_][a-zA-Z0-9_-]{1,24}"
              value={channel}
              onChange={(e) => {
                setChannel(e.target.value);
                setSaved(false);
              }}
              disabled={expired}
            />
          </div>
        </label>
        <div className="range-label">
          <label htmlFor="target">Target connections</label>
          <strong>
            {target}
            <span> / {sub.viewer_limit}</span>
          </strong>
        </div>
        <input
          id="target"
          type="range"
          min="1"
          max={sub.viewer_limit}
          value={target}
          onChange={(e) => {
            setTarget(+e.target.value);
            setSaved(false);
          }}
          disabled={expired}
        />
        <div className="range-ends">
          <span>1 viewer</span>
          <span>{sub.viewer_limit} max</span>
        </div>
        <div className="form-columns">
          <label>
            Start delay
            <select
              value={delay}
              onChange={(e) => setDelay(+e.target.value)}
              disabled={expired}
            >
              {[0, 30, 60, 120, 180, 360].map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? "No delay" : n + " seconds"}
                </option>
              ))}
            </select>
          </label>
          <label>
            Connection ramp
            <select
              value={ramp}
              onChange={(e) => setRamp(+e.target.value)}
              disabled={expired}
            >
              {[0, 60, 300, 600, 1200, 1800].map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? "Immediate" : n / 60 + " minutes"}
                </option>
              ))}
            </select>
          </label>
        </div>
        {error && <Notice error>{error}</Notice>}
        {saved && (
          <Notice>
            Settings saved. The worker applies changes within a few seconds.
          </Notice>
        )}
        <div className="control-actions">
          <button className="button secondary" disabled={busy || expired}>
            Save settings
          </button>
          <button
            type="button"
            className={
              "button " +
              (sub.desired_state === "running" ? "secondary" : "primary")
            }
            onClick={toggle}
            disabled={busy || expired}
          >
            {busy
              ? "Updating…"
              : sub.desired_state === "running"
                ? "Pause engine"
                : "Start engine"}
            <span>{sub.desired_state === "running" ? "Ⅱ" : "▶"}</span>
          </button>
        </div>
      </form>
      {sub.last_error && <Notice error>{sub.last_error}</Notice>}
      <div className="control-foot">
        <span className={"status-dot " + (sub.stream_live ? "online" : "")} />
        {sub.stream_live === true
          ? "Stream is live"
          : sub.stream_live === false
            ? "Stream is offline"
            : "Stream status not yet confirmed"}
      </div>
    </div>
  );
}
