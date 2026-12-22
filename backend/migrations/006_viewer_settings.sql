ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS session_started_at timestamptz;
CREATE TABLE IF NOT EXISTS viewer_settings_history (
  id bigserial PRIMARY KEY,
  subscription_id uuid NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  channel text NOT NULL,
  target_viewers integer NOT NULL,
  start_delay_seconds integer NOT NULL,
  ramp_seconds integer NOT NULL,
  replaced_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS viewer_settings_recent ON viewer_settings_history(subscription_id, id DESC);

ALTER TABLE subscriptions ALTER COLUMN start_delay_seconds SET DEFAULT 300;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='subscriptions'::regclass
                 AND conname='viewer_delay_5min') THEN
    UPDATE subscriptions SET start_delay_seconds=300 WHERE start_delay_seconds>300;
    ALTER TABLE subscriptions
      DROP CONSTRAINT IF EXISTS subscriptions_start_delay_seconds_check,
      DROP CONSTRAINT IF EXISTS subscriptions_ramp_seconds_check,
      ADD CONSTRAINT viewer_delay_5min CHECK (start_delay_seconds BETWEEN 0 AND 300),
      ADD CONSTRAINT viewer_ramp_1h CHECK (ramp_seconds BETWEEN 0 AND 3600);
  END IF;
END $$;
