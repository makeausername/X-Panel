-- Reuse the atomic K/J hourly accumulator only for complete UTC buckets.
-- [start,end) may span no full hour, including a quota reset mid-hour.
CREATE OR REPLACE VIEW xp_meter AS
SELECT s.uid,s.oid,s.plan,s.starts,s.ends,s.cycle_start,s.paid_until,s.name,s.en,s.group_name,
 s.devices,s.speed,s.quota,ceil(m.weighted/104857600)::bigint AS used,s.currency,s.effective,s.anchor_day,
 m.weighted*0.00000095367431640625 AS units,m.uploaded
FROM active_service s
CROSS JOIN LATERAL (
 SELECT least(s.ends,date_trunc('hour',s.cycle_start-interval '1 microsecond','UTC')+interval '1 hour') AS lo,
 date_trunc('hour',s.ends,'UTC') AS hi
) w
CROSS JOIN LATERAL (
 SELECT coalesce(sum(raw),0) AS weighted,coalesce(sum(raw) FILTER (WHERE direction='upload'),0) AS uploaded FROM (
  SELECT weighted AS raw,direction FROM traffic_hours
   WHERE uid=s.uid AND hr>=w.lo AND hr<w.hi
  UNION ALL
  SELECT raw_bytes::numeric*rate,direction FROM measured_usage
   WHERE uid=s.uid AND happened>=s.cycle_start AND happened<w.lo
  UNION ALL
  SELECT raw_bytes::numeric*rate,direction FROM measured_usage
   WHERE uid=s.uid AND happened>=greatest(w.hi,w.lo) AND happened<s.ends
 ) parts
) m;

ALTER TABLE nodes ADD COLUMN IF NOT EXISTS native_profiles bigint[] NOT NULL DEFAULT '{}',
 ADD COLUMN IF NOT EXISTS native_overflow boolean NOT NULL DEFAULT false;
-- A committed change invalidates the next cheap node heartbeat. Shard writers
-- by backend, so ordinary uploads do not serialize on one global counter.
CREATE TABLE IF NOT EXISTS sync_versions(shard int PRIMARY KEY, generation bigint NOT NULL);
CREATE OR REPLACE FUNCTION xp_bump_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO sync_versions AS v VALUES(pg_backend_pid()%256,1)
 ON CONFLICT(shard) DO UPDATE SET generation=v.generation+1;
 RETURN NULL;
END $$;
DO $$
DECLARE tbl text;
BEGIN
 FOREACH tbl IN ARRAY ARRAY['accounts','orders','periods','credentials','incidents','usage_batches','samples'] LOOP
  EXECUTE format('DROP TRIGGER IF EXISTS xp_revision ON %I',tbl);
  EXECUTE format('CREATE TRIGGER xp_revision AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH STATEMENT EXECUTE FUNCTION xp_bump_version()',tbl);
 END LOOP;
END $$;
DROP TRIGGER IF EXISTS xp_revision ON devices;
CREATE TRIGGER xp_revision AFTER INSERT OR DELETE OR UPDATE OF uid,profile_digest,stream_digest,feed_digest,feed_nonce,issued
 ON devices FOR EACH STATEMENT EXECUTE FUNCTION xp_bump_version();
DROP TRIGGER IF EXISTS xp_revision ON nodes;
CREATE TRIGGER xp_revision AFTER UPDATE OF group_name,shared_groups,all_groups,min_level,maintenance,capacity,retired_at,revoked,revision,reset_day
 ON nodes FOR EACH STATEMENT EXECUTE FUNCTION xp_bump_version();
CREATE INDEX IF NOT EXISTS xp_start_boundary ON periods(starts) WHERE NOT revoked;
CREATE INDEX IF NOT EXISTS xp_end_boundary ON periods(ends) WHERE NOT revoked;
CREATE INDEX IF NOT EXISTS xp_recent_node ON transfers(node,completed) WHERE completed IS NOT NULL;
-- 004 and 008 both define this index. Keep the original name.
DROP INDEX IF EXISTS usage_node_time;
