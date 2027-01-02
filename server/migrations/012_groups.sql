-- Explicit additional plan groups. Legacy nodes start with no shared access.
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS shared_groups text NOT NULL DEFAULT ''
 CHECK (shared_groups='' OR shared_groups ~ '^[A-Za-z0-9_-]{1,40}(,[A-Za-z0-9_-]{1,40}){0,15}$');
