-- Keep old plans, orders and nodes at level zero. Public scope is opt-in.
ALTER TABLE plans ADD COLUMN IF NOT EXISTS level integer NOT NULL DEFAULT 0 CHECK (level BETWEEN 0 AND 65535);
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS min_level integer NOT NULL DEFAULT 0 CHECK (min_level BETWEEN 0 AND 65535);
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS all_groups boolean NOT NULL DEFAULT false;
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS native_key text NOT NULL DEFAULT '';
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS native_sid text NOT NULL DEFAULT '';
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS native_ready boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION xp_route(n nodes, grp text, tier integer)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
 SELECT tier >= n.min_level AND (n.all_groups OR grp=n.group_name OR grp=ANY(string_to_array(n.shared_groups,',')))
$$;
