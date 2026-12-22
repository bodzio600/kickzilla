CREATE TABLE IF NOT EXISTS proxies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  url text NOT NULL UNIQUE,
  enabled boolean NOT NULL DEFAULT true,
  checked_at timestamptz,
  check_ok boolean,
  check_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Seeded on every startup so the LAN proxy is always available by default.
INSERT INTO proxies(url) VALUES ('http://192.168.1.32:10101') ON CONFLICT (url) DO NOTHING;
