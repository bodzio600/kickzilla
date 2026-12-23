ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_mode text;
UPDATE orders SET payment_mode=CASE
  WHEN status='test_paid' OR session_id LIKE 'cs_test_%' THEN 'stripe_test'
  WHEN status='paid' OR session_id LIKE 'cs_live_%' THEN 'stripe_live'
  ELSE 'legacy' END WHERE payment_mode IS NULL;
ALTER TABLE orders ALTER COLUMN payment_mode SET NOT NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_intent text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS synced_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS refunded_amount integer NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS disputed boolean NOT NULL DEFAULT false;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS checkout_email text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS sync_failed boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS orders_intent ON orders(payment_intent) WHERE payment_intent IS NOT NULL;
CREATE INDEX IF NOT EXISTS orders_mode_date ON orders(payment_mode,created_at DESC);
CREATE INDEX IF NOT EXISTS orders_user_date ON orders(user_id,created_at DESC);
DROP INDEX IF EXISTS pending_order;
CREATE UNIQUE INDEX IF NOT EXISTS pending_order_mode ON orders(user_id,payment_mode) WHERE status='pending';
