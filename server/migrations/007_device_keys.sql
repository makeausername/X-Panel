-- Existing rows keep their account credential until a device profile is issued.
ALTER TABLE devices ADD COLUMN IF NOT EXISTS profile_digest text;
