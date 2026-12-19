CREATE TABLE IF NOT EXISTS orders (
 id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 plan text NOT NULL, days int NOT NULL CHECK(days IN (7,30)), amount int NOT NULL CHECK(amount>0),
 channel text NOT NULL, slots int NOT NULL, session_id text UNIQUE,
 status text NOT NULL DEFAULT 'pending', created_at timestamptz NOT NULL DEFAULT now(),
 paid_at timestamptz, subscription_id uuid REFERENCES subscriptions(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS pending_order ON orders(user_id) WHERE status='pending';
