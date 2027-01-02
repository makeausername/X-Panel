-- A locator is not a credential. Existing manual profiles have no locator.
ALTER TABLE devices ADD COLUMN IF NOT EXISTS auto_scope text;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS import_digest text;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS import_feed text;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS import_options text;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS import_session text;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS verified_until timestamptz;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS import_until timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS devices_auto_scope ON devices(uid,auto_scope) WHERE auto_scope IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS devices_import_digest ON devices(import_digest) WHERE import_digest IS NOT NULL;
