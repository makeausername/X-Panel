-- Client IDs are separate from the refresh and bounded-transfer credentials.
ALTER TABLE devices ADD COLUMN IF NOT EXISTS stream_digest text;
CREATE UNIQUE INDEX IF NOT EXISTS stream_device ON devices(stream_digest) WHERE stream_digest IS NOT NULL;
ALTER TABLE transfers ADD COLUMN IF NOT EXISTS delivered integer CHECK(delivered BETWEEN 0 AND octets);
CREATE INDEX IF NOT EXISTS stream_receipts ON transfers(uid,claimed) WHERE batch LIKE 'stream-%';
