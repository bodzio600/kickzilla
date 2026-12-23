ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS test_access boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION revoke_admin_test_access() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE subscriptions SET desired_state='paused',expires_at=least(expires_at,now())
    WHERE user_id=NEW.id AND test_access;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS revoke_admin_test_access ON users;
CREATE TRIGGER revoke_admin_test_access AFTER UPDATE OF is_admin ON users
  FOR EACH ROW WHEN (OLD.is_admin AND NOT NEW.is_admin)
  EXECUTE FUNCTION revoke_admin_test_access();
