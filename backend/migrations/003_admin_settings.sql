ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS app_settings (
 id text PRIMARY KEY CHECK(id = 'worker'),
 proxy_attempts integer NOT NULL DEFAULT 3 CHECK(proxy_attempts BETWEEN 1 AND 5),
 provider_timeout_seconds integer NOT NULL DEFAULT 15 CHECK(provider_timeout_seconds BETWEEN 3 AND 30),
 channel_check_seconds integer NOT NULL DEFAULT 30 CHECK(channel_check_seconds BETWEEN 5 AND 120),
 updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO app_settings(id) VALUES ('worker') ON CONFLICT (id) DO NOTHING;
