-- Preserve the original whole-object receipts and the v1 compatibility views.
ALTER TABLE transfers ADD COLUMN IF NOT EXISTS octets integer NOT NULL DEFAULT 1048576 CHECK(octets BETWEEN 1 AND 1048576);
CREATE OR REPLACE VIEW measured_usage AS
 SELECT u.*, u.raw_bytes * 0.00000095367431640625 AS raw_mib,
        u.raw_bytes * 0.00000095367431640625 * u.rate AS hundredths
 FROM (
 SELECT b.node,b.batch,b.uid,b.source,b.happened,b.created,b.rate,t.device,t.direction,
        coalesce(t.octets,coalesce(b.raw_mib,b.mib)*1048576) AS raw_bytes
 FROM usage_batches b LEFT JOIN transfers t ON b.node=t.node AND b.batch=t.batch AND b.source='transfer'
 ) u;

CREATE OR REPLACE VIEW measured_service AS
 SELECT s.uid,s.oid,s.plan,s.starts,s.ends,s.cycle_start,s.paid_until,s.name,s.en,s.group_name,
        s.devices,s.speed,s.quota,ceil(m.units/100.0)::bigint AS used,s.currency,s.effective,s.anchor_day,m.units
 FROM active_service s CROSS JOIN LATERAL (
 SELECT coalesce(sum(b.hundredths),0) AS units FROM measured_usage b
 WHERE b.uid=s.uid AND b.happened>=s.cycle_start AND b.happened<s.ends
 ) m;
