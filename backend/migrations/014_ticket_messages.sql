CREATE TABLE IF NOT EXISTS ticket_messages (
 id bigserial PRIMARY KEY, ticket_id uuid NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
 from_admin boolean NOT NULL, message text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ticket_messages_ticket ON ticket_messages(ticket_id, id);
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS last_from_admin boolean NOT NULL DEFAULT false;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS user_unread boolean NOT NULL DEFAULT false;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS updated_at timestamptz;
UPDATE tickets SET updated_at=created_at WHERE updated_at IS NULL;
ALTER TABLE tickets ALTER COLUMN updated_at SET DEFAULT now();
ALTER TABLE tickets ALTER COLUMN updated_at SET NOT NULL;
CREATE INDEX IF NOT EXISTS tickets_user ON tickets(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS tickets_waiting ON tickets(updated_at) WHERE status='open' AND NOT last_from_admin;
