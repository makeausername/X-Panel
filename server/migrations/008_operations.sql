-- Additive and replayable. Do not change the column order of rated_usage.
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS invite_code text;
UPDATE accounts SET invite_code='i'||replace(gen_random_uuid()::text,'-','') WHERE role='user' AND invite_code IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS accounts_invite_code ON accounts(invite_code) WHERE invite_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS referrals_by_owner ON accounts(invited_by,id) WHERE invited_by IS NOT NULL;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS legacy_invite boolean NOT NULL DEFAULT true;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS first_only boolean NOT NULL DEFAULT false;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS reward_days integer NOT NULL DEFAULT 0 CHECK(reward_days BETWEEN 0 AND 365);
CREATE TABLE IF NOT EXISTS referral_days(
 source bigint PRIMARY KEY REFERENCES orders, inviter bigint NOT NULL REFERENCES accounts,
 invitee bigint NOT NULL REFERENCES accounts, days integer NOT NULL CHECK(days BETWEEN 1 AND 365),
 applied bigint REFERENCES orders, revoked boolean NOT NULL DEFAULT false,
 created timestamptz NOT NULL DEFAULT now(), CHECK(inviter<>invitee));
CREATE UNIQUE INDEX IF NOT EXISTS first_day_award ON referral_days(invitee) WHERE NOT revoked;
CREATE INDEX IF NOT EXISTS pending_days ON referral_days(inviter,source) WHERE applied IS NULL AND NOT revoked;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS feed_digest text;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS issued timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS devices_feed ON devices(feed_digest) WHERE feed_digest IS NOT NULL;
ALTER TABLE transfers ADD COLUMN IF NOT EXISTS direction text NOT NULL DEFAULT 'download' CHECK(direction IN ('upload','download'));
CREATE INDEX IF NOT EXISTS transfer_pending ON transfers(uid,expires) WHERE completed IS NULL;
CREATE INDEX IF NOT EXISTS transfer_node_pending ON transfers(node,expires) WHERE completed IS NULL;
CREATE INDEX IF NOT EXISTS usage_node_time ON usage_batches(node,happened);
CREATE INDEX IF NOT EXISTS orders_customer_paid ON orders(uid,paid_at) WHERE status='paid';
CREATE INDEX IF NOT EXISTS ledger_customer_currency ON ledger(uid,currency);
CREATE OR REPLACE VIEW service_meter AS
 SELECT s.*,coalesce((select sum(hundredths) from rated_usage b where b.uid=s.uid and b.happened>=s.cycle_start and b.happened<s.ends),0)::bigint AS units
 FROM active_service s;
CREATE OR REPLACE VIEW traffic_detail AS
 SELECT b.node,b.uid,b.source,b.happened,b.created,coalesce(b.raw_mib,b.mib) raw_mib,
 b.rate,b.hundredths,t.device,t.direction
 FROM rated_usage b LEFT JOIN transfers t ON b.node=t.node AND b.batch=t.batch AND b.source='transfer';
