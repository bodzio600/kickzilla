ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS fluctuation_percent integer NOT NULL DEFAULT 5 CHECK(fluctuation_percent BETWEEN 0 AND 20);
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS ramp_ease_percent integer NOT NULL DEFAULT 100 CHECK(ramp_ease_percent BETWEEN 0 AND 100);
