ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS ramp_start_percent integer NOT NULL DEFAULT 0 CHECK(ramp_start_percent BETWEEN 0 AND 100);
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS ramp_end_percent integer NOT NULL DEFAULT 0 CHECK(ramp_end_percent BETWEEN 0 AND 100);
ALTER TABLE app_settings DROP COLUMN IF EXISTS ramp_ease_percent;
