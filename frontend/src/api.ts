export type User = {
  id: string;
  email: string;
  display_name: string;
  is_admin: boolean;
  trial_used?: boolean;
};
export type Plan = {
  id: string;
  name: string;
  icon: string;
  price: number;
  weekly: number;
  viewers: number;
  channels: number;
  description: string;
};
export type Subscription = {
  test_access?: boolean;
  id: string;
  plan_id: string;
  channel: string;
  viewer_limit: number;
  target_viewers: number;
  desired_state: string;
  session_started_at: string | null;
  runtime_at: string | null;
  status: string;
  active_viewers: number;
  observed_viewers: number | null;
  stream_live: boolean | null;
  last_error: string | null;
  expires_at: string;
  start_delay_seconds: number;
  ramp_seconds: number;
  fluctuation_percent: number;
  ramp_start_percent: number;
  ramp_end_percent: number;
};
export type Event = {
  id: string;
  message: string;
  level: string;
  created_at: string;
  channel: string;
};
export type DashboardData = {
  availability?: {environment:string; paymentMode:string};
  user: User;
  subscriptions: Subscription[];
  events: Event[];
  worker: { online: boolean; last_seen?: string };
  support: { unread: number; waiting: number };
};
export type Sample = {
  active_viewers: number;
  observed_viewers: number | null;
  created_at: string;
};
export async function api<T = any>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const r = await fetch("/api" + path, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r
    .json()
    .catch(() => ({ message: "The server returned an invalid response." }));
  if (!r.ok)
    throw Object.assign(new Error(
      Array.isArray(data.message)
        ? data.message.join(" ")
        : data.message || "Request failed.",
    ), { status: r.status });
  return data;
}
