ALTER TABLE orders
 ADD COLUMN IF NOT EXISTS recurring boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS stripe_subscription text UNIQUE,
 ADD COLUMN IF NOT EXISTS stripe_invoice text UNIQUE,
 ADD COLUMN IF NOT EXISTS renewal_of uuid REFERENCES orders(id) ON DELETE CASCADE,
 ADD COLUMN IF NOT EXISTS renewal_status text,
 ADD COLUMN IF NOT EXISTS period_end timestamptz,
 ADD COLUMN IF NOT EXISTS cancel_at_end boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS next_attempt timestamptz,
 ADD COLUMN IF NOT EXISTS invoice_url text;
CREATE UNIQUE INDEX IF NOT EXISTS one_recurring_account ON orders(user_id,payment_mode)
 WHERE stripe_subscription IS NOT NULL AND renewal_status NOT IN ('canceled','incomplete_expired');
