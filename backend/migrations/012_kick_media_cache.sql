CREATE TABLE IF NOT EXISTS kick_media_cache (
  path text PRIMARY KEY,
  payload jsonb NOT NULL,
  fetched_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS kick_media_expiry ON kick_media_cache(expires_at);
