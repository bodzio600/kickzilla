ALTER TABLE viewer_samples ADD COLUMN IF NOT EXISTS channel text;

-- A settings snapshot contains the channel in use immediately before replacement.
UPDATE viewer_samples v
SET channel = COALESCE((
  SELECT h.channel FROM viewer_settings_history h
  WHERE h.subscription_id = v.subscription_id AND h.replaced_at > v.created_at
  ORDER BY h.replaced_at, h.id LIMIT 1
), s.channel)
FROM subscriptions s
WHERE s.id = v.subscription_id AND v.channel IS NULL
  AND v.created_at >= now() - interval '72 hours';
CREATE INDEX IF NOT EXISTS idx_samples_expiry ON viewer_samples(created_at);
