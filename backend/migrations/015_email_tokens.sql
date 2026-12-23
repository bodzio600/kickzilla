-- A registration lives here until its link is confirmed, so an unconfirmed address never owns an account.
CREATE TABLE IF NOT EXISTS email_tokens (
 token_hash text PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('register','reset')),
 email text NOT NULL, password_hash text, display_name text,
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
 CHECK (kind='reset' OR (password_hash IS NOT NULL AND display_name IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS email_tokens_email ON email_tokens(email, created_at DESC);
