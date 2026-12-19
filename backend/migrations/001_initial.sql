CREATE TABLE IF NOT EXISTS users (
 id uuid PRIMARY KEY, email text UNIQUE NOT NULL, password_hash text NOT NULL,
 display_name text NOT NULL, trial_used boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
 token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS subscriptions (
 id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 plan_id text NOT NULL, channel text NOT NULL, viewer_limit integer NOT NULL CHECK(viewer_limit > 0 AND viewer_limit <= 600),
 target_viewers integer NOT NULL CHECK(target_viewers > 0 AND target_viewers <= viewer_limit),
 desired_state text NOT NULL DEFAULT 'paused' CHECK(desired_state IN ('running','paused')),
 status text NOT NULL DEFAULT 'paused', active_viewers integer NOT NULL DEFAULT 0,
 observed_viewers integer, stream_live boolean, last_error text, start_delay_seconds integer NOT NULL DEFAULT 0 CHECK(start_delay_seconds BETWEEN 0 AND 360),
 ramp_seconds integer NOT NULL DEFAULT 300 CHECK(ramp_seconds BETWEEN 0 AND 1800),
 expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), runtime_at timestamptz
);
CREATE TABLE IF NOT EXISTS events (
 id bigserial PRIMARY KEY, subscription_id uuid NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
 level text NOT NULL DEFAULT 'info', message text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS viewer_samples (
 id bigserial PRIMARY KEY, subscription_id uuid NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
 active_viewers integer NOT NULL, observed_viewers integer, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS worker_runtime (
 id text PRIMARY KEY, last_seen timestamptz NOT NULL DEFAULT now(), version text NOT NULL
);
CREATE TABLE IF NOT EXISTS tickets (
 id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 subject text NOT NULL, message text NOT NULL, status text NOT NULL DEFAULT 'open', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_events_subscription_time ON events(subscription_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_samples_subscription_time ON viewer_samples(subscription_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON subscriptions(user_id);
