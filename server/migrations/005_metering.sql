-- Account for fractional rates once per cycle rather than rounding each batch.
-- 001-003 are replayed on local startup, so keep this definition last.
CREATE OR REPLACE VIEW rated_usage AS
 SELECT b.*,coalesce(b.raw_mib,b.mib)*b.rate AS hundredths FROM usage_batches b;
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS cpu_ms bigint NOT NULL DEFAULT 0;
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS disk_free bigint NOT NULL DEFAULT 0;
INSERT INTO tasks(name,minutes) VALUES('weeklyReport',10080),('monthlyReport',43200) ON CONFLICT DO NOTHING;
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS state_digest text NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS notice_version int NOT NULL DEFAULT 1;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS notice_read int NOT NULL DEFAULT 0;
CREATE OR REPLACE VIEW base_service AS
WITH current_period AS (
 SELECT p.*,o.plan,o.snapshot FROM periods p JOIN orders o ON o.id=p.oid
 WHERE NOT p.revoked AND p.starts<=now() AND p.ends>now()
), windows AS (
 SELECT p.*,max(t) AS cycle_start FROM current_period p
 CROSS JOIN LATERAL (
 SELECT greatest(p.starts, date_trunc('month',m) + (least(p.anchor_day,extract(day from date_trunc('month',m)+interval '1 month - 1 day')::int)-1)*interval '1 day' + (p.starts-date_trunc('day',p.starts))) AS t
 FROM generate_series(date_trunc('month',p.starts),date_trunc('month',now()), interval '1 month') m
 ) z WHERE t<=now() GROUP BY p.oid,p.uid,p.starts,p.ends,p.anchor_day,p.revoked,p.plan,p.snapshot
)
SELECT w.anchor_day,w.uid,w.oid,w.plan,w.starts,w.ends,w.cycle_start,
 (SELECT max(ends) FROM periods p WHERE p.uid=w.uid AND NOT revoked) AS paid_until,
 w.snapshot->>'name' AS name,w.snapshot->>'en' AS en,w.snapshot->>'group_name' AS group_name,
 (w.snapshot->>'devices')::integer AS devices, (w.snapshot->>'speed')::integer AS speed,
 (w.snapshot->>'quota')::bigint AS quota,
 coalesce((SELECT ceil(sum(hundredths)/100) FROM rated_usage b WHERE b.uid=w.uid AND b.happened>=w.cycle_start AND b.happened<w.ends),0)::bigint AS used
FROM windows w;
