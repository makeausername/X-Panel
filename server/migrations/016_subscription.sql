ALTER TABLE accounts ADD COLUMN IF NOT EXISTS subscription_paused boolean NOT NULL DEFAULT false;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS sub_digest text;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS sub_primary boolean NOT NULL DEFAULT false;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS sub_last timestamptz;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS sub_window timestamptz;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS sub_hits integer NOT NULL DEFAULT 0;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS sub_limited timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS devices_sub_digest ON devices(sub_digest) WHERE sub_digest IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS devices_sub_primary ON devices(uid) WHERE sub_primary;
