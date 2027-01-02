ALTER TABLE plans ADD COLUMN IF NOT EXISTS reset_day integer NOT NULL DEFAULT 0 CHECK(reset_day BETWEEN -1 AND 31);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS part_paid bigint NOT NULL DEFAULT 0 CHECK(part_paid>=0 AND part_paid<=amount);
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS invite_since timestamptz;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS invite_limit integer NOT NULL DEFAULT 0;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS invite_days integer NOT NULL DEFAULT 0;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS profile_mode text NOT NULL DEFAULT 'select';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS refresh_hours integer NOT NULL DEFAULT 6;
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS xray_ready boolean NOT NULL DEFAULT false;
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS box_ready boolean NOT NULL DEFAULT false;
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS connections integer;
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS display_name text NOT NULL DEFAULT '';
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS display_en text NOT NULL DEFAULT '';
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS reset_day integer NOT NULL DEFAULT 1 CHECK(reset_day BETWEEN 1 AND 31);
ALTER TABLE transfers ADD COLUMN IF NOT EXISTS review_note text;
ALTER TABLE transfers ADD COLUMN IF NOT EXISTS reviewer bigint REFERENCES accounts;
ALTER TABLE transfers ADD COLUMN IF NOT EXISTS transport text NOT NULL DEFAULT 'legacy';
CREATE INDEX IF NOT EXISTS xp_pending_review ON transfers(expires) WHERE completed IS NULL;
CREATE INDEX IF NOT EXISTS xp_usage_time ON usage_batches(happened,node,uid);
CREATE OR REPLACE FUNCTION xp_node_start(d integer,at_time timestamptz) RETURNS timestamptz LANGUAGE sql STABLE STRICT AS $$
 SELECT max(t) FROM (SELECT m+(least(d,extract(day from m+interval '1 month - 1 day')::int)-1)*interval '1 day' AS t
 FROM generate_series(date_trunc('month',at_time)-interval '1 month',date_trunc('month',at_time),interval '1 month') m) a WHERE t<=at_time
$$;
CREATE OR REPLACE VIEW base_service AS
WITH current_period AS (
 SELECT p.*,o.plan,o.snapshot FROM periods p JOIN orders o ON o.id=p.oid
 WHERE NOT p.revoked AND p.starts<=now() AND p.ends>now()
), windows AS (
 SELECT p.*,max(t) AS cycle_start FROM current_period p
 CROSS JOIN LATERAL (
 SELECT CASE WHEN p.snapshot->>'reset_day'='-1' THEN p.starts ELSE greatest(p.starts, date_trunc('month',m) + (least(coalesce(nullif((p.snapshot->>'reset_day')::integer,0),p.anchor_day),extract(day from date_trunc('month',m)+interval '1 month - 1 day')::int)-1)*interval '1 day' + CASE WHEN coalesce((p.snapshot->>'reset_day')::int,0)>0 THEN interval '0' ELSE p.starts-date_trunc('day',p.starts) END) END AS t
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
