-- Run by scripts/test-worker.sh: seed, restart the worker (cleanup runs at startup), check.
\set ON_ERROR_STOP on
\if :seed
INSERT INTO users(id,email,password_hash,display_name) VALUES('00000000-0000-4000-8000-000000000001','retention@example.test','x','R');
INSERT INTO subscriptions(id,user_id,plan_id,channel,viewer_limit,target_viewers,expires_at)
 SELECT ('00000000-0000-4000-8000-00000000001'||i)::uuid,'00000000-0000-4000-8000-000000000001','egg','c',1,1,now() FROM generate_series(1,2) i;
INSERT INTO events(subscription_id,message) SELECT '00000000-0000-4000-8000-000000000011',i::text FROM generate_series(1,1500) i;
INSERT INTO events(subscription_id,message,created_at) VALUES
 ('00000000-0000-4000-8000-000000000012','old',now()-interval '31 days'),
 ('00000000-0000-4000-8000-000000000012','kept',now()-interval '29 days');
INSERT INTO sessions(token_hash,user_id,expires_at) VALUES('old','00000000-0000-4000-8000-000000000001',now()-interval '1 day'),
 ('kept','00000000-0000-4000-8000-000000000001',now()+interval '1 day');
INSERT INTO email_tokens(token_hash,kind,email,expires_at) VALUES('old','reset','r@example.test',now()-interval '2 hours'),
 ('kept','reset','r@example.test',now()+interval '1 hour');
-- 60 recent cancelled, plus old ones: cancelled (deleted) and paid, refunded, pending, charged (kept).
INSERT INTO orders(id,user_id,plan,days,amount,channel,slots,payment_mode,status,created_at,paid_at,payment_intent)
 SELECT gen_random_uuid(),'00000000-0000-4000-8000-000000000001',plan,7,1,'c',1,'dry_run',status,created,paid,intent FROM (
  SELECT 'recent' plan,'cancelled' status,now() created,NULL::timestamptz paid,NULL intent FROM generate_series(1,60)
  UNION ALL SELECT 'old','failed',now()-interval '91 days',NULL,NULL
  UNION ALL SELECT 'kept','test_paid',now()-interval '900 days',now()-interval '900 days',NULL
  UNION ALL SELECT 'kept','refunded',now()-interval '900 days',now()-interval '900 days',NULL
  UNION ALL SELECT 'kept','pending',now()-interval '900 days',NULL,NULL
  UNION ALL SELECT 'kept','cancelled',now()-interval '900 days',NULL,'pi_test') o;
\else
DO $$ DECLARE u uuid := '00000000-0000-4000-8000-000000000001'; BEGIN
 ASSERT (SELECT count(*)=1000 AND min(message::int)=501 FROM events WHERE subscription_id='00000000-0000-4000-8000-000000000011'), 'event row limit';
 ASSERT (SELECT array_agg(message)=ARRAY['kept'] FROM events WHERE subscription_id='00000000-0000-4000-8000-000000000012'), 'event age';
 ASSERT (SELECT array_agg(token_hash)=ARRAY['kept'] FROM sessions WHERE user_id=u), 'sessions';
 ASSERT (SELECT array_agg(token_hash)=ARRAY['kept'] FROM email_tokens WHERE email='r@example.test'), 'email tokens';
 ASSERT (SELECT count(*) FILTER (WHERE plan='recent')=50 AND count(*) FILTER (WHERE plan='old')=0
   AND count(*) FILTER (WHERE plan='kept')=4 FROM orders WHERE user_id=u), 'orders';
END $$;
\echo 'PASS: hourly retention limits.'
\endif
