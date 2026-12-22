-- Arrival style and natural fluctuation become per-subscription settings, moved
-- from the global worker app_settings so each account tunes its own channel.
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS fluctuation_percent integer NOT NULL DEFAULT 10 CHECK(fluctuation_percent BETWEEN 0 AND 20);
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS ramp_start_percent integer NOT NULL DEFAULT 0 CHECK(ramp_start_percent BETWEEN 0 AND 100);
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS ramp_end_percent integer NOT NULL DEFAULT 0 CHECK(ramp_end_percent BETWEEN 0 AND 100);

-- Raise the default from the previous 5 to 10. Backfill only the subscriptions
-- still sitting on the old default, and only on the first run (once the column
-- default below becomes 10, the guard never matches again).
DO $$
BEGIN
  IF (SELECT column_default FROM information_schema.columns
      WHERE table_name='subscriptions' AND column_name='fluctuation_percent') = '5' THEN
    UPDATE subscriptions SET fluctuation_percent=10 WHERE fluctuation_percent=5;
  END IF;
END $$;
ALTER TABLE subscriptions ALTER COLUMN fluctuation_percent SET DEFAULT 10;
