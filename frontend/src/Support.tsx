import { FormEvent, ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, CheckCheck, Inbox, MessageCircle, Plus, RotateCcw, Search, Send } from "lucide-react";
import { api } from "./api";
import { checkerLink } from "./checkerPath";
import { Notice } from "./components";
import "./support.css";

type Ticket = {
  id: string;
  subject: string;
  status: "open" | "closed";
  last_from_admin: boolean;
  created_at: string;
  updated_at: string;
};
type Message = { id: string; from_admin: boolean; message: string; created_at: string };
type UserTicket = Ticket & { message: string; user_unread: boolean };
type AdminTicket = Ticket & { email: string; display_name: string };
type AdminRow = AdminTicket & { preview: string };
type AdminThread = AdminTicket & {
  messages: Message[];
  channel: string | null;
  plan_id: string | null;
  expires_at: string | null;
};
type Filter = "waiting" | "answered" | "closed" | "all";
type InboxPage = { items: AdminRow[]; hasMore: boolean; counts: Record<Filter, number> };

const filters: [Filter, string][] = [
  ["waiting", "Needs reply"],
  ["answered", "Answered"],
  ["closed", "Closed"],
  ["all", "All"],
];
const when = (value: string) => {
  const date = new Date(value);
  return date.toLocaleString([], date.toDateString() === new Date().toDateString()
    ? { hour: "2-digit", minute: "2-digit" }
    : { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
};
// Unsent replies survive switching between conversations (until a page reload).
const drafts = new Map<string, string>();

// ponytail: polling every 5s; move to SSE if replies need to appear instantly.
function usePoll<T>(path: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => {
    let active = true;
    let timer = 0;
    const load = async () => {
      try {
        const result = await api<T>(path);
        if (active) { setData(result); setError(""); }
      } catch (e) {
        if (active) setError((e as Error).message);
      }
    };
    const tick = async () => {
      if (!document.hidden) await load();
      if (active) timer = window.setTimeout(tick, 5000);
    };
    void load().then(() => { if (active) timer = window.setTimeout(tick, 5000); });
    return () => { active = false; clearTimeout(timer); };
  }, [path, version]);
  return { data, error, reload };
}

function useTicketParam() {
  const [params, setParams] = useSearchParams();
  const open = (id: string | null) => setParams((current) => {
    const next = new URLSearchParams(current);
    if (id) next.set("ticket", id); else next.delete("ticket");
    next.delete("subject");
    return next;
  });
  return [params.get("ticket"), open] as const;
}

function Status({ ticket, admin }: { ticket: Ticket; admin?: boolean }) {
  if (ticket.status === "closed") return <span className="badge neutral">Closed</span>;
  if (ticket.last_from_admin) return <span className="badge green">Answered</span>;
  return <span className="badge amber">{admin ? "Needs reply" : "Waiting for support"}</span>;
}

function Messages({ messages, admin, customer }: { messages: Message[]; admin?: boolean; customer: string }) {
  const box = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [messages.length]);
  return (
    <ol className="support-messages" ref={box} tabIndex={0} aria-label="Conversation">
      {messages.map((m) => (
        <li key={m.id} className={m.from_admin === Boolean(admin) ? "mine" : ""}>
          <small>
            <b>{m.from_admin === Boolean(admin) ? "You" : m.from_admin ? "kickZILLA support" : customer}</b>
            <time dateTime={m.created_at}>{when(m.created_at)}</time>
          </small>
          <p>{m.message}</p>
        </li>
      ))}
    </ol>
  );
}

function Composer({ draftKey, label, placeholder, send, closeLabel }: {
  draftKey: string;
  label: string;
  placeholder: string;
  send: (message: string, close: boolean) => Promise<unknown>;
  closeLabel?: string;
}) {
  const [text, setText] = useState(drafts.get(draftKey) || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function change(value: string) {
    setText(value);
    if (value) drafts.set(draftKey, value); else drafts.delete(draftKey);
  }
  async function submit(close: boolean) {
    if (busy || !text.trim()) return;
    setBusy(true);
    setError("");
    try {
      await send(text, close);
      change("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="support-composer" onSubmit={(e) => { e.preventDefault(); void submit(false); }}>
      {error && <Notice error>{error}</Notice>}
      <textarea
        aria-label="Your reply"
        placeholder={placeholder}
        rows={3}
        maxLength={4000}
        value={text}
        readOnly={busy}
        onChange={(e) => change(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void submit(false); }
        }}
      />
      <div>
        <small>Ctrl + Enter to send</small>
        {closeLabel && (
          <button type="button" className="button secondary" disabled={busy || !text.trim()} onClick={() => submit(true)}>
            {closeLabel}
          </button>
        )}
        <button className="button primary" disabled={busy || !text.trim()}>
          {busy ? "Sending…" : label}<Send size={15} />
        </button>
      </div>
    </form>
  );
}

function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return <div className="support-empty">{icon}<b>{title}</b>{children && <span>{children}</span>}</div>;
}

export function Support() {
  const [params] = useSearchParams();
  const [selected, open] = useTicketParam();
  const [creating, setCreating] = useState(params.has("subject"));
  const { data: tickets, error, reload } = usePoll<UserTicket[]>("/tickets");
  const showForm = !selected && (creating || tickets?.length === 0);

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Support</h1>
          <p>Ask a question, report an issue or request a plan. Replies appear here.</p>
        </div>
        <button className="button primary" onClick={() => { open(null); setCreating(true); }}>
          <Plus size={16} />New request
        </button>
      </div>
      {error && <Notice error>{error}</Notice>}
      <section className={`support-shell ${selected || showForm ? "has-detail" : ""}`}>
        <div className="support-list">
          <div className="support-list-head"><h2>Your requests</h2><span className="badge neutral">{tickets?.length ?? "…"}</span></div>
          <ul>
            {tickets?.map((t) => (
              <li key={t.id} className={`support-row ${t.id === selected ? "selected" : ""}`}>
                <button onClick={() => open(t.id)} aria-current={t.id === selected}>
                  <span className="support-row-top">
                    {t.user_unread && <span className="alert-dot"><span className="sr-only">New reply</span></span>}
                    <b>{t.subject}</b><time dateTime={t.updated_at}>{when(t.updated_at)}</time>
                  </span>
                  <span className="support-preview">{t.message}</span>
                  <Status ticket={t} />
                </button>
              </li>
            ))}
          </ul>
          {tickets?.length === 0 && <Empty icon={<Inbox size={24} />} title="No requests yet." />}
        </div>
        <div className="support-detail">
          {selected ? <UserThread key={selected} id={selected} back={() => { setCreating(false); open(null); }} changed={reload} />
            : showForm ? (
              <NewTicket
                subject={params.get("subject") || ""}
                back={tickets?.length ? () => { setCreating(false); open(null); } : undefined}
                created={(id) => { setCreating(false); open(id); reload(); }}
              />
            ) : <Empty icon={<MessageCircle size={26} />} title="Select a request">Or start a new one.</Empty>}
        </div>
      </section>
    </>
  );
}

function NewTicket({ subject, back, created }: { subject: string; back?: () => void; created: (id: string) => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      const ticket = await api<Ticket>("/tickets", "POST", {
        subject: form.get("subject"),
        message: form.get("message"),
      });
      created(ticket.id);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <form className="form-stack support-new" onSubmit={submit}>
      <div className="support-thread-head">
        {back && <button type="button" className="icon-button support-back" onClick={back} aria-label="Back to requests"><ArrowLeft size={20} /></button>}
        <h2>New request</h2>
      </div>
      <label>
        Subject
        <input name="subject" defaultValue={subject} placeholder="What can we help with?" required minLength={3} maxLength={120} />
      </label>
      <label>
        Message
        <textarea name="message" placeholder="Tell us what happened, or which plan you need…" rows={7} required minLength={10} maxLength={4000} />
      </label>
      {error && <Notice error>{error}</Notice>}
      <button className="button primary" disabled={busy}>{busy ? "Sending…" : "Send request"}<Send size={15} /></button>
      <p className="muted small-text">Check back here for the answer. Email notifications are not configured.</p>
    </form>
  );
}

function UserThread({ id, back, changed }: { id: string; back: () => void; changed: () => void }) {
  const { data, error, reload } = usePoll<UserTicket & { messages: Message[] }>(`/tickets/${id}`);
  // Opening a thread marks it as read, so refresh the list's unread dots.
  useEffect(() => { if (data) changed(); }, [data?.messages.length, changed]);
  return (
    <>
      <div className="support-thread-head">
        <button className="icon-button support-back" onClick={back} aria-label="Back to requests"><ArrowLeft size={20} /></button>
        <h2>{data?.subject ?? "Loading…"}</h2>
        {data && <Status ticket={data} />}
      </div>
      {error && <Notice error>{error}</Notice>}
      {data && (
        <>
          <Messages messages={data.messages} customer="You" />
          <Composer
            draftKey={id}
            label="Send"
            placeholder={data.status === "closed" ? "Still need help? Replying reopens this request…" : "Write a message…"}
            send={async (message) => { await api(`/tickets/${id}/messages`, "POST", { message }); reload(); }}
          />
        </>
      )}
    </>
  );
}

export function SupportInbox() {
  const [selected, open] = useTicketParam();
  const [filter, setFilter] = useState<Filter>("waiting");
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const { data, error, reload } = usePoll<InboxPage>(
    `/admin/tickets?${new URLSearchParams({ status: filter, q: query, page: String(page) })}`,
  );
  const items = data?.items ?? [];
  // Bulk actions only ever touch rows that are visible right now.
  const chosen = items.filter((t) => checked.has(t.id)).map((t) => t.id);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery(typed.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [typed]);
  useEffect(() => {
    // The last ticket on a later page was handled: step back.
    if (data && !data.items.length && page > 1) setPage(page - 1);
  }, [data]);

  function show(next: Filter) {
    setFilter(next);
    setPage(1);
    setChecked(new Set());
  }
  function toggle(id: string) {
    const next = new Set(checked);
    if (!next.delete(id)) next.add(id);
    setChecked(next);
  }
  function advance(id: string) {
    const index = items.findIndex((t) => t.id === id);
    open((items[index + 1] ?? items[index - 1])?.id ?? null);
  }
  async function reply(ids: string[], message: string, close: boolean) {
    await api("/admin/tickets/reply", "POST", { ids, message, close });
    reload();
  }
  async function setStatus(ids: string[], status: "open" | "closed") {
    setBusy(true);
    setFailure("");
    try {
      await api("/admin/tickets", "PATCH", { ids, status });
      setChecked(new Set());
      reload();
      return true;
    } catch (e) {
      setFailure((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {(failure || error) && <Notice error>{failure || error}</Notice>}
      <section className={`support-shell ${selected || chosen.length ? "has-detail" : ""}`}>
        <div className="support-list">
          <div className="support-tools">
            <label className="support-search">
              <Search size={16} />
              <input type="search" aria-label="Search tickets" placeholder="Search customer or ticket" value={typed}
                maxLength={200} onChange={(e) => setTyped(e.target.value)} />
            </label>
            <div className="support-filters" role="group" aria-label="Filter tickets">
              {filters.map(([key, label]) => (
                <button key={key} aria-pressed={filter === key} onClick={() => show(key)}>
                  {label}<span>{data?.counts[key] ?? "–"}</span>
                </button>
              ))}
            </div>
          </div>
          {items.length > 0 && (
            <label className="support-select-all">
              <input type="checkbox" checked={chosen.length === items.length}
                ref={(el) => { if (el) el.indeterminate = chosen.length > 0 && chosen.length < items.length; }}
                onChange={() => setChecked(new Set(chosen.length === items.length ? [] : items.map((t) => t.id)))} />
              {chosen.length ? `${chosen.length} selected` : "Select all"}
            </label>
          )}
          <ul>
            {items.map((t) => (
              <li key={t.id} className={`support-row ${t.id === selected ? "selected" : ""}`}>
                <label className="support-check">
                  <input type="checkbox" aria-label={`Select ${t.subject}`} checked={checked.has(t.id)} onChange={() => toggle(t.id)} />
                </label>
                <button onClick={() => { setChecked(new Set()); open(t.id); }} aria-current={t.id === selected}>
                  <span className="support-row-top">
                    {t.status === "open" && !t.last_from_admin && <span className="alert-dot" />}
                    <b>{t.subject}</b><time dateTime={t.updated_at}>{when(t.updated_at)}</time>
                  </span>
                  <span className="support-customer">{t.display_name} · {t.email}</span>
                  <span className="support-preview">{t.last_from_admin && "You: "}{t.preview}</span>
                  {filter === "all" && <Status ticket={t} admin />}
                </button>
              </li>
            ))}
          </ul>
          {!items.length && (data
            ? <Empty icon={<CheckCheck size={24} />} title={query ? "Nothing matches here." : filter === "waiting" ? "All caught up." : "No tickets here."} />
            : !error && <p className="support-empty" role="status">Loading…</p>)}
          {(page > 1 || data?.hasMore) && (
            <div className="support-pages">
              <button className="button secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
              <span>Page {page}</span>
              <button className="button secondary" disabled={!data?.hasMore} onClick={() => setPage(page + 1)}>Next</button>
            </div>
          )}
        </div>
        <div className="support-detail">
          {chosen.length > 0 ? (
            <>
              <div className="support-thread-head">
                <button className="icon-button support-back" onClick={() => setChecked(new Set())} aria-label="Clear selection"><ArrowLeft size={20} /></button>
                <h2>{chosen.length} {chosen.length === 1 ? "ticket" : "tickets"} selected</h2>
                <button className="button secondary" disabled={busy} onClick={() => setStatus(chosen, filter === "closed" ? "open" : "closed")}>
                  {filter === "closed" ? "Reopen all" : "Close all"}
                </button>
              </div>
              <ul className="support-chosen">
                {items.filter((t) => checked.has(t.id)).map((t) => <li key={t.id}><b>{t.subject}</b><span>{t.email}</span></li>)}
              </ul>
              <Composer
                key="bulk"
                draftKey="bulk"
                label={`Send to ${chosen.length}`}
                closeLabel="Send & close"
                placeholder="Every selected customer gets this reply in their own ticket…"
                send={async (message, close) => { await reply(chosen, message, close); setChecked(new Set()); }}
              />
            </>
          ) : selected ? (
            <AdminThreadView
              key={selected}
              id={selected}
              busy={busy}
              back={() => open(null)}
              setStatus={(status) => setStatus([selected], status)}
              reply={async (message, close) => {
                await reply([selected], message, close);
                if (close) advance(selected);
              }}
            />
          ) : <Empty icon={<MessageCircle size={26} />} title="Select a ticket">Tick several to answer or close them together.</Empty>}
        </div>
      </section>
    </>
  );
}

function AdminThreadView({ id, busy, back, setStatus, reply }: {
  id: string;
  busy: boolean;
  back: () => void;
  setStatus: (status: "open" | "closed") => Promise<boolean>;
  reply: (message: string, close: boolean) => Promise<void>;
}) {
  const { data, error, reload } = usePoll<AdminThread>(`/admin/tickets/${id}`);
  const next = data?.status === "open" ? "closed" : "open";
  return (
    <>
      <div className="support-thread-head">
        <button className="icon-button support-back" onClick={back} aria-label="Back to tickets"><ArrowLeft size={20} /></button>
        <div>
          <h2>{data?.subject ?? "Loading…"}</h2>
          {data && (
            <p>
              {data.display_name} · {data.email}
              {data.plan_id && <> · {data.plan_id} plan{new Date(data.expires_at!) < new Date() && " (expired)"} · <Link to={checkerLink(data.channel!)}>{data.channel}</Link></>}
            </p>
          )}
        </div>
        {data && <Status ticket={data} admin />}
        {data && (
          <button className="button secondary" disabled={busy} onClick={async () => { if (await setStatus(next)) reload(); }}>
            {next === "closed" ? <CheckCheck size={16} /> : <RotateCcw size={16} />}{next === "closed" ? "Close" : "Reopen"}
          </button>
        )}
      </div>
      {error && <Notice error>{error}</Notice>}
      {data && (
        <>
          <Messages messages={data.messages} admin customer={data.display_name} />
          <Composer
            draftKey={id}
            label="Send reply"
            closeLabel="Send & close"
            placeholder={`Reply to ${data.display_name}…`}
            send={async (message, close) => { await reply(message, close); reload(); }}
          />
        </>
      )}
    </>
  );
}
