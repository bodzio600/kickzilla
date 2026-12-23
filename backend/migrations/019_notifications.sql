CREATE TABLE IF NOT EXISTS notification_settings (
  kind text PRIMARY KEY,
  discord boolean NOT NULL DEFAULT false,
  email boolean NOT NULL DEFAULT false
);
INSERT INTO notification_settings(kind) VALUES ('purchase'),('renewal'),('refund'),('test')
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS notification_queue (
  order_id uuid REFERENCES orders(id) ON DELETE CASCADE,
  kind text REFERENCES notification_settings(kind),
  medium text CHECK (medium IN ('discord','email')),
  attempts int NOT NULL DEFAULT 0,
  due timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  PRIMARY KEY(order_id,kind,medium)
);
CREATE INDEX IF NOT EXISTS notifications_due ON notification_queue(due) WHERE sent_at IS NULL AND attempts<5;

-- Both Stripe reconciliation paths and new renewal invoices commit their alerts with the order.
CREATE OR REPLACE FUNCTION queue_order_notification() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE event_kind text;
BEGIN
  IF TG_OP='UPDATE' AND NEW.status=OLD.status THEN RETURN NEW; END IF;
  event_kind := CASE
    WHEN NEW.status='test_paid' THEN 'test'
    WHEN NEW.payment_mode='stripe_live' AND NEW.status='refunded' THEN 'refund'
    WHEN NEW.payment_mode='stripe_live' AND NEW.status='paid' AND NEW.renewal_of IS NOT NULL THEN 'renewal'
    WHEN NEW.payment_mode='stripe_live' AND NEW.status='paid' THEN 'purchase'
  END;
  INSERT INTO notification_queue(order_id,kind,medium)
    SELECT NEW.id,kind,m FROM notification_settings CROSS JOIN (VALUES ('discord'),('email')) channels(m)
    WHERE kind=event_kind AND CASE WHEN m='discord' THEN discord ELSE email END
    ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER notify_order AFTER INSERT OR UPDATE OF status ON orders
FOR EACH ROW EXECUTE FUNCTION queue_order_notification();
