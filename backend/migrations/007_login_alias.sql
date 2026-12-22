ALTER TABLE users ADD COLUMN IF NOT EXISTS login_alias text
  CHECK (login_alias ~ '^[a-z0-9_][a-z0-9_-]{1,39}$');
CREATE UNIQUE INDEX IF NOT EXISTS users_login_alias ON users(login_alias)
  WHERE login_alias IS NOT NULL;
