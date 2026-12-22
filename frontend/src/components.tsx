import { ChannelPreview } from "./ChannelPreview";
import { FormEvent, useId, useState } from "react";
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
    ramping: "Connections joining",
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
// Leave intervals with missing readings open and space samples by their timestamps.
function chartPath(values: (number | null)[], times: number[], max: number) {
  const start = times[0];
  const duration = times[times.length - 1] - start;
  let path = "";
  let previous: number | undefined;
  values.forEach((value, i) => {
    if (value == null) {
      previous = undefined;
      return;
    }
    const x = duration ? ((times[i] - start) / duration) * 1000 : 500;
    const y = 100 - (value / max) * 100;
    const point = `${x.toFixed(2)} ${y.toFixed(2)}`;
    // The worker writes a sample every 15 seconds. Leave longer outages visible.
    if (previous === undefined || times[i] - previous > 45_000) {
      path += `M ${point} h 0.001 M ${point} `;
    } else {
      path += `L ${point} `;
    }
    previous = times[i];
  });
  return path;
}

function ViewerSeries({
  label,
  tone,
  values,
  times,
}: {
  label: string;
  tone: "observed" | "sessions";
  values: (number | null)[];
  times: number[];
}) {
  const titleId = useId();
  const readings = values.filter((value): value is number => value != null);
  const peak = Math.max(0, ...readings);
  const unit = 10 ** Math.floor(Math.log10(Math.max(peak, 1)));
  const max = ([1, 2, 5, 10].find((step) => step * unit >= peak) ?? 10) * unit;
  const avg = Math.round(readings.reduce((sum, value) => sum + value, 0) / readings.length);
  return (
    <figure className={`chart-series ${tone}`} aria-labelledby={titleId}>
      <figcaption className="chart-series-heading">
        <h3 id={titleId}><i aria-hidden="true" />{label}</h3>
        {readings.length > 0 && (
          <span>Peak <b>{peak.toLocaleString()}</b> <span aria-hidden="true">·</span> Avg <b>{avg.toLocaleString()}</b></span>
        )}
      </figcaption>
      {readings.length > 0 ? (
        <div className="chart-plot">
          <div className="chart-axis" aria-hidden="true"><span>{max.toLocaleString()}</span><span>0</span></div>
          <svg
            viewBox="0 0 1000 100"
            preserveAspectRatio="none"
            role="img"
            aria-label={`${label} over time, scale from zero to ${max.toLocaleString()}`}
          >
            <path
              d={chartPath(values, times, max)}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </div>
      ) : (
        <p className="chart-no-readings">No readings in this period</p>
      )}
    </figure>
  );
}

export function ViewerChart({ samples }: { samples: Sample[] }) {
  if (samples.length === 0) {
    return <p className="chart-no-readings">No history yet</p>;
  }
  const times = samples.map((sample) => Date.parse(sample.created_at));
  const first = new Date(times[0]);
  const last = new Date(times[times.length - 1]);
  const acrossDays = first.toDateString() !== last.toDateString();
  const format = new Intl.DateTimeFormat(undefined, {
    ...(acrossDays ? { month: "short", day: "numeric" } : {}),
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <div className="chart">
      <ViewerSeries label="Connected sessions" tone="sessions" times={times} values={samples.map((sample) => sample.active_viewers)} />
      <ViewerSeries label="Kick viewers" tone="observed" times={times} values={samples.map((sample) => sample.observed_viewers)} />
      <div className="chart-times" aria-label="Sample times">
        <time dateTime={first.toISOString()}>{format.format(first)}</time>
        {times.length > 1 && <time dateTime={last.toISOString()}>{format.format(last)}</time>}
      </div>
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
    <div className="panel control-panel" id="viewer-controls">
      <div className="panel-heading">
        <div className="icon-box" aria-hidden="true">
          <Eye size={18} />
        </div>
        <div>
          <h2>Viewer settings</h2>
          <p>{sub.active_viewers.toLocaleString()} connected · {sub.target_viewers.toLocaleString()} target</p>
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
              pattern="[a-zA-Z0-9_][a-zA-Z0-9_\-]{1,24}"
              value={channel}
              onChange={(e) => {
                setChannel(e.target.value);
                setSaved(false);
              }}
              disabled={expired}
            />
          </div>
        </label>
        {channel.trim().toLowerCase() !== sub.channel && <ChannelPreview channel={channel} />}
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
          <span>1 connection</span>
          <span>{sub.viewer_limit} max</span>
        </div>
        <div className="form-columns">
          <label>
            Start delay
            <select
              value={delay}
              onChange={(e) => {
                setDelay(+e.target.value);
                setSaved(false);
              }}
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
              onChange={(e) => {
                setRamp(+e.target.value);
                setSaved(false);
              }}
              disabled={expired}
            >
              {[0, 15, 30, 60, 120, 300, 600, 1200, 1800].map((n) => (
                <option key={n} value={n}>
                  {n === 0
                    ? "Immediate"
                    : n < 60
                      ? n + " seconds"
                      : n === 60
                        ? "1 minute"
                        : n / 60 + " minutes"}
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
