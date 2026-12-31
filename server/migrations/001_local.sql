CREATE TABLE IF NOT EXISTS settings (
 id int PRIMARY KEY CHECK(id=1), name text NOT NULL DEFAULT 'X-Panel', color text NOT NULL DEFAULT '#3157d5',
 registration boolean NOT NULL DEFAULT true, payments boolean NOT NULL DEFAULT true,
 license text NOT NULL DEFAULT 'sandbox', timezone text NOT NULL DEFAULT 'Asia/Shanghai',
 contact text NOT NULL DEFAULT 'help@example.invalid', notice text NOT NULL DEFAULT '', notice_en text NOT NULL DEFAULT '',
 guide text NOT NULL DEFAULT '', guide_en text NOT NULL DEFAULT '', link text NOT NULL DEFAULT ''
);
INSERT INTO settings(id) VALUES(1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS accounts (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, email text UNIQUE NOT NULL, pass_hash text NOT NULL, role text NOT NULL,
 mfa text NOT NULL DEFAULT '', recovery text NOT NULL DEFAULT '', last_step bigint NOT NULL DEFAULT -1, suspended boolean NOT NULL DEFAULT false,
 lang text NOT NULL, zone text NOT NULL DEFAULT 'Asia/Shanghai', marketing boolean NOT NULL DEFAULT false,
 tag text NOT NULL DEFAULT '', invited_by bigint REFERENCES accounts, created timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
 digest text PRIMARY KEY, uid bigint REFERENCES accounts NOT NULL, area text NOT NULL, expires timestamptz NOT NULL, created timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS mailbox (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, email text NOT NULL, purpose text NOT NULL,
 digest text NOT NULL, expires timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS plans (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name text NOT NULL, en text NOT NULL,
 price bigint NOT NULL CHECK(price>=0), currency text NOT NULL, months int NOT NULL, quota bigint NOT NULL,
 devices int NOT NULL, speed int NOT NULL, group_name text NOT NULL, active boolean NOT NULL DEFAULT true, revision int NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS coupons (
 code text PRIMARY KEY, discount int NOT NULL CHECK(discount BETWEEN 1 AND 95), remaining int NOT NULL CHECK(remaining>=0), expires timestamptz NOT NULL, active boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS orders (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, uid bigint NOT NULL REFERENCES accounts, request_key text NOT NULL,
 plan bigint NOT NULL REFERENCES plans, snapshot jsonb NOT NULL, amount bigint NOT NULL, currency text NOT NULL, coupon text REFERENCES coupons,
 status text NOT NULL DEFAULT 'pending', paid_at timestamptz, created timestamptz NOT NULL DEFAULT now(), UNIQUE(uid,request_key)
);
CREATE TABLE IF NOT EXISTS transactions (
 reference text PRIMARY KEY, oid bigint REFERENCES orders, amount bigint NOT NULL, currency text NOT NULL, status text NOT NULL, created timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ledger (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, uid bigint NOT NULL REFERENCES accounts, oid bigint REFERENCES orders, kind text NOT NULL, amount bigint NOT NULL, currency text NOT NULL, note text NOT NULL DEFAULT '', created timestamptz DEFAULT now(), UNIQUE(oid,kind)
);
CREATE TABLE IF NOT EXISTS periods (
 oid bigint PRIMARY KEY REFERENCES orders, uid bigint NOT NULL REFERENCES accounts, starts timestamptz NOT NULL, ends timestamptz NOT NULL,
 anchor_day int NOT NULL, revoked boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS periods_user ON periods(uid,ends);
CREATE TABLE IF NOT EXISTS devices (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, uid bigint NOT NULL REFERENCES accounts, label text NOT NULL, created timestamptz DEFAULT now(), UNIQUE(uid,label)
);
CREATE TABLE IF NOT EXISTS credentials(uid bigint PRIMARY KEY REFERENCES accounts, digest text NOT NULL, changed timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS tickets (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, uid bigint NOT NULL REFERENCES accounts, subject text NOT NULL, status text DEFAULT 'open', updated timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS replies (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, ticket bigint NOT NULL REFERENCES tickets, uid bigint NOT NULL REFERENCES accounts, body text NOT NULL, internal boolean NOT NULL, created timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, uid bigint NOT NULL REFERENCES accounts, kind text NOT NULL, message text NOT NULL DEFAULT '', created timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor bigint, action text NOT NULL, target text NOT NULL, trace text NOT NULL, created timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS nodes (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name text NOT NULL UNIQUE, group_name text NOT NULL, digest text NOT NULL UNIQUE, enrolled boolean DEFAULT false,
 expires timestamptz NOT NULL, maintenance boolean DEFAULT false, revoked boolean DEFAULT false, revision int DEFAULT 1, applied int DEFAULT 0,
 heartbeat timestamptz, checked timestamptz, reachable boolean, running boolean, last_error text DEFAULT ''
);
CREATE TABLE IF NOT EXISTS usage_batches (
 node bigint REFERENCES nodes, batch text, uid bigint REFERENCES accounts NOT NULL, mib bigint NOT NULL CHECK(mib>0), happened timestamptz NOT NULL,
 created timestamptz DEFAULT now(), PRIMARY KEY(node,batch)
);
CREATE INDEX IF NOT EXISTS usage_account ON usage_batches(uid,happened);
CREATE TABLE IF NOT EXISTS reminders(uid bigint REFERENCES accounts, oid bigint REFERENCES orders, PRIMARY KEY(uid,oid));
