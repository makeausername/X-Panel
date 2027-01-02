ALTER TABLE plans ADD COLUMN IF NOT EXISTS grid text NOT NULL DEFAULT '-',
 ADD COLUMN IF NOT EXISTS product text NOT NULL DEFAULT 'standard',
 ADD COLUMN IF NOT EXISTS ip_cap integer NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS connection_cap integer NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS bind_hwid boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS shared_speed boolean NOT NULL DEFAULT false;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS hardware text, ADD COLUMN IF NOT EXISTS client_family text;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS gateway text NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS mailer text NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS order_children ON orders(parent,kind,paid_at) WHERE status='paid';
CREATE TABLE IF NOT EXISTS stream_slots(
 node bigint NOT NULL REFERENCES nodes, flow text NOT NULL, uid bigint NOT NULL REFERENCES accounts,
 device bigint NOT NULL REFERENCES devices ON DELETE CASCADE, origin_hash text NOT NULL,
 until_at timestamptz NOT NULL, PRIMARY KEY(node,flow));
CREATE INDEX IF NOT EXISTS slot_account ON stream_slots(uid,until_at);
CREATE TABLE IF NOT EXISTS speed_slots(uid bigint PRIMARY KEY REFERENCES accounts,next_at timestamptz NOT NULL);
CREATE OR REPLACE VIEW active_service AS
SELECT b.uid,b.oid,coalesce(u.plan,b.plan) plan,b.starts,b.ends,greatest(b.cycle_start,z.reset_at) cycle_start,b.paid_until,
 coalesce(u.snapshot->>'name',b.name) AS name,coalesce(u.snapshot->>'en',b.en) AS en,b.group_name,
 coalesce((u.snapshot->>'devices')::int,b.devices) devices,
 coalesce((u.snapshot->>'speed')::int,b.speed) speed,
 coalesce((u.snapshot->>'quota')::bigint,b.quota)+coalesce(extra.total,0)::bigint quota,b.used,
 o.currency,coalesce(u.snapshot,o.snapshot) effective,b.anchor_day
FROM base_service b
JOIN orders o ON o.id=b.oid
LEFT JOIN orders u ON u.parent=b.oid AND u.kind='upgrade' AND u.status='paid'
LEFT JOIN LATERAL (SELECT max(paid_at) reset_at FROM orders WHERE parent=b.oid AND kind='reset' AND status='paid') z ON true
LEFT JOIN LATERAL (
 SELECT sum((a.snapshot->>'quota')::bigint) total FROM orders a
 WHERE a.parent=b.oid AND a.kind='pack' AND a.status='paid' AND a.cycle=greatest(b.cycle_start,z.reset_at)
) extra ON true;

CREATE TABLE IF NOT EXISTS traffic_hours(
 hr timestamptz NOT NULL, uid bigint NOT NULL, node bigint NOT NULL, device bigint NOT NULL, proto text NOT NULL, direction text NOT NULL,
 raw_bytes bigint NOT NULL, weighted numeric NOT NULL, batches bigint NOT NULL, PRIMARY KEY(uid,hr,node,device,proto,direction));
CREATE INDEX IF NOT EXISTS batches_by_time ON usage_batches(happened);
CREATE INDEX IF NOT EXISTS traffic_by_time ON traffic_hours(hr);
CREATE OR REPLACE VIEW traffic_source AS
SELECT date_trunc('hour',u.happened AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' hr,u.uid,u.node,coalesce(u.device,0) device,
 coalesce(t.transport,u.source) proto,coalesce(u.direction,'unknown') direction,u.raw_bytes,u.raw_bytes::numeric*u.rate weighted,u.batch,u.happened
 FROM measured_usage u LEFT JOIN transfers t ON t.node=u.node AND t.batch=u.batch AND u.source='transfer';
CREATE OR REPLACE FUNCTION xp_hour() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO traffic_hours AS h SELECT hr,uid,node,device,proto,direction,raw_bytes,weighted,1 FROM traffic_source
 WHERE node=NEW.node AND batch=NEW.batch
 ON CONFLICT(uid,hr,node,device,proto,direction) DO UPDATE SET
 raw_bytes=h.raw_bytes+excluded.raw_bytes, weighted=h.weighted+excluded.weighted,batches=h.batches+1;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS xp_hourly ON usage_batches;
CREATE TRIGGER xp_hourly AFTER INSERT ON usage_batches FOR EACH ROW EXECUTE FUNCTION xp_hour();
INSERT INTO traffic_hours SELECT hr,uid,node,device,proto,direction,sum(raw_bytes),sum(weighted),count(*) FROM traffic_source
 WHERE NOT EXISTS(SELECT 1 FROM traffic_hours) GROUP BY 1,2,3,4,5,6 ON CONFLICT DO NOTHING;

-- Fall back to receipts for business time zones whose local day boundary
-- intersects a UTC hour. Empty branches have one-time predicates.
CREATE OR REPLACE VIEW traffic_report AS
WITH zone AS (SELECT NOT EXISTS (SELECT 1 FROM settings CROSS JOIN generate_series(0,12) m
 WHERE extract(minute from (((date_trunc('month',now() at time zone timezone)-m*interval '1 month') at time zone timezone) at time zone 'UTC'))<>0) AS aligned)
SELECT hr happened,uid,node,device,proto,direction,raw_bytes,weighted,batches FROM traffic_hours WHERE (SELECT aligned FROM zone)
UNION ALL
SELECT u.happened,u.uid,u.node,coalesce(u.device,0),coalesce(t.transport,u.source),coalesce(u.direction,'unknown'),u.raw_bytes,u.raw_bytes::numeric*u.rate,1::bigint
FROM measured_usage u LEFT JOIN transfers t ON t.node=u.node AND t.batch=u.batch AND u.source='transfer' WHERE NOT (SELECT aligned FROM zone);
