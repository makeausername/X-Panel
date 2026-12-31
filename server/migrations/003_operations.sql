CREATE TABLE IF NOT EXISTS observations(node bigint REFERENCES nodes, slot timestamptz NOT NULL, online boolean, reachable boolean, PRIMARY KEY(node,slot));
ALTER TABLE coupons ADD COLUMN IF NOT EXISTS renewal boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS articles(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,name text NOT NULL,en text NOT NULL,body text NOT NULL,body_en text NOT NULL,active boolean DEFAULT true);
CREATE TABLE IF NOT EXISTS alerts(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,node bigint REFERENCES nodes,created timestamptz DEFAULT now(),resolved timestamptz);
CREATE UNIQUE INDEX IF NOT EXISTS unresolved ON alerts(node) WHERE resolved IS NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'subscription';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS parent bigint REFERENCES orders;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cycle timestamptz;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS addon boolean NOT NULL DEFAULT false;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS closure_requested boolean NOT NULL DEFAULT false;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS grant_token text NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS policy text NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS policy_en text NOT NULL DEFAULT '';
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS policy_accepted timestamptz;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS policy_version text;
ALTER TABLE replies ADD COLUMN IF NOT EXISTS attachment text NOT NULL DEFAULT '';
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS reason text NOT NULL DEFAULT '';
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS sid bigint GENERATED ALWAYS AS IDENTITY;
CREATE UNIQUE INDEX IF NOT EXISTS upgrade_once ON orders(parent) WHERE kind='upgrade' AND status='paid';

-- Original periods remain immutable. An upgrade changes the current entitlement,
-- and a pack adds quota only to the cycle in which it was purchased.
CREATE OR REPLACE VIEW active_service AS
SELECT b.uid,b.oid,coalesce(u.plan,b.plan) plan,b.starts,b.ends,b.cycle_start,b.paid_until,
 coalesce(u.snapshot->>'name',b.name) AS name,coalesce(u.snapshot->>'en',b.en) AS en,b.group_name,
 coalesce((u.snapshot->>'devices')::int,b.devices) devices,
 coalesce((u.snapshot->>'speed')::int,b.speed) speed,
 coalesce((u.snapshot->>'quota')::bigint,b.quota)+coalesce(extra.total,0)::bigint quota,b.used,
 o.currency,coalesce(u.snapshot,o.snapshot) effective,b.anchor_day
FROM base_service b
JOIN orders o ON o.id=b.oid
LEFT JOIN orders u ON u.parent=b.oid AND u.kind='upgrade' AND u.status='paid'
LEFT JOIN LATERAL (
 SELECT sum((a.snapshot->>'quota')::bigint) total FROM orders a
 WHERE a.parent=b.oid AND a.kind='pack' AND a.status='paid' AND a.cycle=b.cycle_start
) extra ON true;
