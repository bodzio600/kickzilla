import { FormEvent, ReactNode, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, User } from "./api";
import { Notice, StatusBadge } from "./components";

type Settings = {
  proxy_attempts: number;
  provider_timeout_seconds: number;
  channel_check_seconds: number;
  fluctuation_percent: number;
  ramp_start_percent: number;
  ramp_end_percent: number;
  updated_at: string;
};
type AdminSubscription = {
  id: string;
  email: string;
  channel: string;
  plan_id: string;
  target_viewers: number;
  desired_state: "running" | "paused";
  status: string;
  expires_at: string;
};
type Ticket = {
  id: string;
  email: string;
  subject: string;
  message: string;
  status: "open" | "closed";
  created_at: string;
};
type Page<T> = { items: T[]; hasMore: boolean };
type Update = (id: string, values: object) => void;

const sections = [
  ["settings", "Worker settings"],
  ["users", "Users"],
  ["subscriptions", "Subscriptions"],
  ["tickets", "Support tickets"],
] as const;
const advancedFields = [
  ["proxy_attempts", "Maximum proxy attempts per request", 1, 5],
  ["provider_timeout_seconds", "Provider timeout (seconds)", 3, 30],
  ["channel_check_seconds", "Channel check interval (seconds)", 5, 120],
] as const;
const numberFields = [
  ...advancedFields,
  ["fluctuation_percent", "Natural fluctuation, % of target (0 = off)", 0, 20],
] as const;
// Curve shape only; how long arrival takes is each channel's "Connection ramp".
const arrivalStyles = [
  ["0,0", "Gentle: slow start, slow finish"],
  ["50,50", "Steady: even pace"],
  ["100,0", "Fast start: most viewers early"],
  ["100,100", "Fast: quick bursts at start and end"],
] as const;
const date = (value: string) => new Date(value).toLocaleString();

export function AdminPanel() {
  const [params] = useSearchParams();
  const section = sections.find(([key]) => key === params.get("section"))?.[0] ?? "settings";

  return (
    <>
      <div className="page-heading"><h1>Administration</h1></div>
      <nav className="admin-tabs" aria-label="Administration">
        {sections.map(([key, label]) => (
          <Link
            key={key}
            className={`button ${section === key ? "primary" : "secondary"}`}
            aria-current={section === key ? "page" : false}
            to={`?section=${key}`}
          >
            {label}
          </Link>
        ))}
      </nav>
      {section === "settings" && <WorkerSettings />}
      {section === "users" && (
        <AdminList<User & { created_at: string }>
          key="users"
          resource="users"
          headers={["Name", "Email", "Role", "Joined"]}
          row={(user) => (
            <>
              <td>{user.display_name}</td>
              <td>{user.email}</td>
              <td>{user.is_admin ? "Administrator" : "User"}</td>
              <td>{date(user.created_at)}</td>
            </>
          )}
        />
      )}
      {section === "subscriptions" && (
        <AdminList<AdminSubscription>
          key="subscriptions"
          resource="subscriptions"
          headers={["Channel", "Account", "Plan", "Target", "Status", "Expires", "Action"]}
          row={(sub, update, busy) => (
            <>
              <td>{sub.channel}</td>
              <td>{sub.email}</td>
              <td>{sub.plan_id}</td>
              <td>{sub.target_viewers}</td>
              <td><StatusBadge status={sub.status} /></td>
              <td>{date(sub.expires_at)}</td>
              <td>
                {sub.status !== "expired" && (
                  <button
                    className="button secondary"
                    disabled={busy}
                    onClick={() => update(sub.id, {
                      desiredState: sub.desired_state === "paused" ? "running" : "paused",
                    })}
                  >
                    {sub.desired_state === "paused" ? "Start" : "Pause"}
                  </button>
                )}
              </td>
            </>
          )}
        />
      )}
      {section === "tickets" && (
        <AdminList<Ticket>
          key="tickets"
          resource="tickets"
          headers={["Ticket", "Account", "Status", "Submitted", "Action"]}
          row={(ticket, update, busy) => (
            <>
              <td>
                <details>
                  <summary>{ticket.subject}</summary>
                  <p className="admin-ticket-message">{ticket.message}</p>
                </details>
              </td>
              <td>{ticket.email}</td>
              <td>{ticket.status === "open" ? "Open" : "Closed"}</td>
              <td>{date(ticket.created_at)}</td>
              <td>
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => update(ticket.id, {
                    status: ticket.status === "open" ? "closed" : "open",
                  })}
                >
                  {ticket.status === "open" ? "Close" : "Reopen"}
                </button>
              </td>
            </>
          )}
        />
      )}
    </>
  );
}

function WorkerSettings() {
  const [settings, setSettings] = useState<Settings>();
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Settings>("/admin/settings")
      .then(setSettings)
      .catch((error: Error) => setError(error.message));
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const [rampStart, rampEnd] = String(form.get("arrival")).split(",").map(Number);
    const values = {
      ...Object.fromEntries(numberFields.map(([key]) => [key, Number(form.get(key))])),
      ramp_start_percent: rampStart,
      ramp_end_percent: rampEnd,
    };
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const saved = await api<Settings>("/admin/settings", "PATCH", values);
      setSettings(saved);
      setStatus("Settings saved. The worker reads changes within a few seconds.");
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel" aria-label="Worker settings">
      {error && <Notice error>{error}</Notice>}
      {status && <Notice>{status}</Notice>}
      {settings ? (
        <form className="form-stack" onSubmit={save} key={settings.updated_at}>
          <div className="admin-settings-grid">
            <label>
              Arrival style
              <select name="arrival" disabled={busy}
                defaultValue={`${settings.ramp_start_percent},${settings.ramp_end_percent}`}>
                {arrivalStyles.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                {!arrivalStyles.some(([v]) => v === `${settings.ramp_start_percent},${settings.ramp_end_percent}`) && (
                  <option value={`${settings.ramp_start_percent},${settings.ramp_end_percent}`}>
                    Custom ({settings.ramp_start_percent} / {settings.ramp_end_percent})
                  </option>
                )}
              </select>
              <small className="muted">To make viewers arrive sooner, shorten the channel's Connection ramp in Viewer engine.</small>
            </label>
            {numberFields.slice(advancedFields.length).map(([key, label, min, max]) => (
              <label key={key}>
                {label}
                <input name={key} type="number" min={min} max={max}
                  defaultValue={settings[key]} required disabled={busy} />
              </label>
            ))}
          </div>
          <details>
            <summary>Advanced connection settings</summary>
            <div className="admin-settings-grid">
              {advancedFields.map(([key, label, min, max]) => (
                <label key={key}>
                  {label}
                  <input name={key} type="number" min={min} max={max}
                    defaultValue={settings[key]} required disabled={busy} />
                </label>
              ))}
            </div>
          </details>
          <div className="admin-toolbar">
            <button className="button primary" disabled={busy}>Save worker settings</button>
            <small className="muted">Last saved {date(settings.updated_at)}</small>
          </div>
        </form>
      ) : !error && <p role="status">Loading settings…</p>}
    </section>
  );
}

function AdminList<T extends { id: string }>({
  resource, headers, row,
}: {
  resource: "users" | "subscriptions" | "tickets";
  headers: string[];
  row: (item: T, update: Update, busy: boolean) => ReactNode;
}) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page<T>>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const path = `/admin/${resource}`;
  const pagePath = `${path}?page=${page}`;

  useEffect(() => {
    let active = true;
    api<Page<T>>(pagePath)
      .then((result) => { if (active) setData(result); })
      .catch((error: Error) => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [pagePath]);

  function changePage(next: number) {
    setData(undefined);
    setError("");
    setPage(next);
  }

  async function update(id: string, values: object) {
    setBusy(true);
    setError("");
    try {
      await api(`${path}/${id}`, "PATCH", values);
      setData(await api<Page<T>>(pagePath));
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      {error && <Notice error>{error}</Notice>}
      {data?.items.length ? (
        <div className="admin-table-scroll" tabIndex={0} role="region" aria-label={resource}>
          <table className="admin-table">
            <thead>
              <tr>{headers.map((header) => <th key={header} scope="col">{header}</th>)}</tr>
            </thead>
            <tbody>
              {data.items.map((item) => <tr key={item.id}>{row(item, update, busy)}</tr>)}
            </tbody>
          </table>
        </div>
      ) : !error && <p role="status">{data ? "No records found." : "Loading…"}</p>}
      {(page > 1 || data?.hasMore) && (
        <div className="admin-toolbar">
          <button className="button secondary" onClick={() => changePage(page - 1)}
            disabled={page === 1 || busy}>Previous</button>
          <span>Page {page}</span>
          <button className="button secondary" onClick={() => changePage(page + 1)}
            disabled={!data?.hasMore || busy}>Next</button>
        </div>
      )}
    </section>
  );
}
